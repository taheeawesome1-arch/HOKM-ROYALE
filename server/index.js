const express = require("express");
const http = require("http");
const cors = require("cors");
const crypto = require("crypto");
const { Server } = require("socket.io");
const {
  RULES,
  createMatch,
  dealFirstFive,
  startNextHand,
  selectTrump,
  playCard,
  finishTrick,
  clearGameTimers,
  getPlayerView,
} = require("./gameEngine");

// Reads your live website URL online; stays open (*) while testing locally
// Automatically strips any trailing slash so CORS never blocks mobile browsers
const ALLOWED_ORIGINS = process.env.CLIENT_ORIGIN
  ? process.env.CLIENT_ORIGIN.split(",")
      .map((url) => url.trim().replace(/\/+$/, ""))
      .filter(Boolean)
  : "*";

const app = express();
app.use(cors({ origin: ALLOWED_ORIGINS }));

app.get("/", (req, res) => {
  res.send("Hokm Royale server is ALIVE!");
});

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: ALLOWED_ORIGINS,
    methods: ["GET", "POST"],
  },
  pingInterval: 15000,
  pingTimeout: 25000,
});

const rooms = new Map();
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function safeCb(cb) {
  return typeof cb === "function" ? cb : () => {};
}

function generateRoomCode() {
  let code = "";
  do {
    code = "";
    for (let i = 0; i < 6; i++) {
      code += CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)];
    }
  } while (rooms.has(code));
  return code;
}

function generateToken() {
  return crypto.randomBytes(16).toString("hex");
}

function cleanName(name, fallback) {
  const trimmed = String(name || "").trim().slice(0, 18);
  return trimmed || fallback;
}

function ensureSpectators(room) {
  if (!Array.isArray(room.spectators)) {
    room.spectators = [];
  }
  return room.spectators;
}

function resetTrickTracker(room) {
  room.trackedHandNumber = null;
  room.playerTricksWon = [0, 0, 0, 0];
  room.countedTrickKeys = new Set();
}

function ensureTrickTracker(room, handNumber) {
  if (
    !Array.isArray(room.playerTricksWon) ||
    !(room.countedTrickKeys instanceof Set) ||
    room.trackedHandNumber !== handNumber
  ) {
    room.trackedHandNumber = handNumber;
    room.playerTricksWon = [0, 0, 0, 0];
    room.countedTrickKeys = new Set();
  }
}

// Tracks how many tricks each individual seat (0–3) won in the current hand
function recordPlayerTrickIfNeeded(room, baseView) {
  if (!baseView) return [0, 0, 0, 0];
  ensureTrickTracker(room, baseView.handNumber);

  const shouldCount =
    (baseView.resolvingTrick ||
      baseView.phase === "hand_over" ||
      baseView.phase === "match_over") &&
    baseView.lastTrick &&
    typeof baseView.lastTrick.winnerSeat === "number";

  if (shouldCount) {
    const winSeat = baseView.lastTrick.winnerSeat;
    if (winSeat >= 0 && winSeat <= 3) {
      const cardId = baseView.lastTrick.winningCard?.id;
      const trickKey = cardId
        ? `${baseView.handNumber}:${cardId}`
        : `${baseView.handNumber}:${baseView.tricksWon?.A ?? 0}-${baseView.tricksWon?.B ?? 0}:${winSeat}`;
      if (!room.countedTrickKeys.has(trickKey)) {
        room.countedTrickKeys.add(trickKey);
        room.playerTricksWon[winSeat] += 1;
      }
    }
  }

  return [...room.playerTricksWon];
}

function getPublicRoom(room) {
  const spectators = ensureSpectators(room);
  const seats = [0, 1, 2, 3].map((seatIndex) => {
    const player = room.players.find((p) => p.seat === seatIndex);
    if (!player) return null;
    return {
      seat: player.seat,
      team: player.seat % 2 === 0 ? "A" : "B",
      name: player.name,
      avatar: player.avatar,
      ready: player.ready,
      connected: player.connected,
      isHost: player.token === room.hostToken,
    };
  });

  return {
    code: room.code,
    phase: room.phase,
    targetScore: room.targetScore || 7,
    players: seats,
    playerCount: room.players.length,
    spectators: spectators.map((s) => ({
      name: s.name,
      avatar: s.avatar,
    })),
    spectatorCount: spectators.length,
    allReady:
      room.players.length === 4 &&
      room.players.every((p) => p.ready && p.connected),
  };
}

// Build a strictly read-only spectator view (zero private cards leaked)
function getSpectatorView(room, precomputedTricksWon) {
  if (!room.game) return null;
  const fallbackToken = room.players[0]?.token;
  if (!fallbackToken) return null;
  const baseView = getPlayerView(room, fallbackToken);
  const playerTricksWon =
    precomputedTricksWon || recordPlayerTrickIfNeeded(room, baseView);
  return {
    ...baseView,
    mySeat: null,
    myHand: [],
    legalCardIds: [],
    isSpectator: true,
    spectatorCount: ensureSpectators(room).length,
    playerTricksWon,
  };
}

function broadcastRoom(room) {
  io.to(room.code).emit("room_update", getPublicRoom(room));
}

// Sends each player their OWN private view and spectators a zero-card view
function broadcastGameState(room) {
  if (!room.game) return;
  const spectatorCount = ensureSpectators(room).length;
  const refToken = room.players[0]?.token;
  const refView = refToken ? getPlayerView(room, refToken) : null;
  const playerTricksWon = recordPlayerTrickIfNeeded(room, refView);

  for (const player of room.players) {
    if (player.connected && player.socketId) {
      const view = getPlayerView(room, player.token);
      io.to(player.socketId).emit("game_update", {
        ...view,
        isSpectator: false,
        spectatorCount,
        playerTricksWon,
      });
    }
  }

  const specView = getSpectatorView(room, playerTricksWon);
  if (specView) {
    for (const spectator of ensureSpectators(room)) {
      if (spectator.connected && spectator.socketId) {
        io.to(spectator.socketId).emit("game_update", specView);
      }
    }
  }
}

function findPlayerRoom(socketId) {
  for (const room of rooms.values()) {
    const player = room.players.find((p) => p.socketId === socketId);
    if (player) return { room, player };
  }
  return null;
}

function findSpectatorRoom(socketId) {
  for (const room of rooms.values()) {
    const spectators = ensureSpectators(room);
    const spectator = spectators.find((s) => s.socketId === socketId);
    if (spectator) return { room, spectator };
  }
  return null;
}

function detachSocketFromOldRoom(socket) {
  const foundPlayer = findPlayerRoom(socket.id);
  if (foundPlayer) {
    const { room, player } = foundPlayer;
    socket.leave(room.code);
    player.connected = false;
    broadcastRoom(room);
  }

  const foundSpectator = findSpectatorRoom(socket.id);
  if (foundSpectator) {
    const { room, spectator } = foundSpectator;
    socket.leave(room.code);
    room.spectators = ensureSpectators(room).filter(
      (s) => s.socketId !== spectator.socketId
    );
    broadcastRoom(room);
  }
}

function launchMatch(room) {
  if (room.game) clearGameTimers(room.game);
  resetTrickTracker(room);
  const game = createMatch(room);
  broadcastRoom(room);
  broadcastGameState(room);

  // Give clients time to animate the Ace Draw, then deal first 5 cards & let Hakem pick trump
  const drawDuration = Math.min(game.aceDraw.length * 320 + 1800, 7500);
  game.timers.phase = setTimeout(() => {
    if (!rooms.has(room.code) || !room.game || room.game !== game) return;
    game.phase = "choosing_trump";
    dealFirstFive(game);
    broadcastGameState(room);
    console.log(`Room ${room.code}: Hakem is seat ${game.hakemSeat} choosing trump.`);
  }, drawDuration);
}

io.on("connection", (socket) => {
  console.log("Client connected:", socket.id);

  // CREATE A PRIVATE ROOM
  socket.on("create_room", (payload = {}, callback) => {
    const cb = safeCb(callback);
    detachSocketFromOldRoom(socket);

    const code = generateRoomCode();
    const token =
      typeof payload.playerToken === "string" && payload.playerToken.length >= 16
        ? payload.playerToken
        : generateToken();

    const player = {
      token,
      socketId: socket.id,
      seat: 0,
      name: cleanName(payload.name, "Player 1"),
      avatar: String(payload.avatar || "👑").slice(0, 4),
      ready: false,
      connected: true,
    };

    const targetScore = Number(payload.targetScore) === 3 ? 3 : 7;

    const room = {
      code,
      hostToken: token,
      phase: "lobby",
      targetScore,
      players: [player],
      spectators: [],
      game: null,
      cleanupTimer: null,
      trackedHandNumber: null,
      playerTricksWon: [0, 0, 0, 0],
      countedTrickKeys: new Set(),
    };

    rooms.set(code, room);
    socket.join(code);
    console.log(`Room ${code} created by ${player.name} (First to ${targetScore})`);

    cb({
      ok: true,
      code,
      playerToken: token,
      seat: player.seat,
      isSpectator: false,
      room: getPublicRoom(room),
      game: null,
    });
    broadcastRoom(room);
  });

  // JOIN (RECONNECT, TAKE OPEN/OFFLINE SEAT, OR SPECTATE IF FULL)
  socket.on("join_room", (payload = {}, callback) => {
    const cb = safeCb(callback);
    const code = String(payload.code || "").trim().toUpperCase();
    const room = rooms.get(code);

    if (!room) {
      return cb({ ok: false, error: "Room not found. Check the 6-character code." });
    }

    ensureSpectators(room);

    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }

    const incomingToken =
      typeof payload.playerToken === "string" ? payload.playerToken : "";
    const existing = incomingToken
      ? room.players.find((p) => p.token === incomingToken)
      : null;

    // 1. Reconnecting player with matching token
    if (existing) {
      const oldFound = findPlayerRoom(socket.id);
      if (oldFound && oldFound.room.code !== room.code) {
        detachSocketFromOldRoom(socket);
      }
      existing.socketId = socket.id;
      existing.connected = true;
      if (payload.name && room.phase === "lobby") {
        existing.name = cleanName(payload.name, existing.name);
      }
      if (payload.avatar && room.phase === "lobby") {
        existing.avatar = String(payload.avatar).slice(0, 4);
      }

      socket.join(code);
      console.log(`${existing.name} reconnected to room ${code} (seat ${existing.seat})`);

      const baseView = room.game ? getPlayerView(room, existing.token) : null;
      const gameView = baseView
        ? {
            ...baseView,
            isSpectator: false,
            spectatorCount: room.spectators.length,
            playerTricksWon: recordPlayerTrickIfNeeded(room, baseView),
          }
        : null;

      cb({
        ok: true,
        code,
        playerToken: existing.token,
        seat: existing.seat,
        isSpectator: false,
        reconnected: true,
        room: getPublicRoom(room),
        game: gameView,
      });
      broadcastRoom(room);
      if (gameView) socket.emit("game_update", gameView);
      return;
    }

    // 2. If there is a completely empty seat (< 4 players), fill it
    if (room.players.length < 4) {
      detachSocketFromOldRoom(socket);

      const takenSeats = new Set(room.players.map((p) => p.seat));
      const seat = [0, 1, 2, 3].find((s) => !takenSeats.has(s));
      const token =
        incomingToken.length >= 16 ? incomingToken : generateToken();

      const player = {
        token,
        socketId: socket.id,
        seat,
        name: cleanName(payload.name, `Player ${seat + 1}`),
        avatar: String(payload.avatar || "🦁").slice(0, 4),
        ready: false,
        connected: true,
      };

      room.players.push(player);
      socket.join(code);
      console.log(`${player.name} joined room ${code} (seat ${seat})`);

      const baseView = room.game ? getPlayerView(room, player.token) : null;
      const gameView = baseView
        ? {
            ...baseView,
            isSpectator: false,
            spectatorCount: room.spectators.length,
            playerTricksWon: recordPlayerTrickIfNeeded(room, baseView),
          }
        : null;

      cb({
        ok: true,
        code,
        playerToken: token,
        seat,
        isSpectator: false,
        room: getPublicRoom(room),
        game: gameView,
      });
      broadcastRoom(room);
      if (gameView) socket.emit("game_update", gameView);
      return;
    }

    // 3. If a seated player is offline/disconnected, let the new player take over that seat
    const offlinePlayer = room.players.find((p) => !p.connected);
    if (offlinePlayer) {
      detachSocketFromOldRoom(socket);
      const token =
        incomingToken.length >= 16 ? incomingToken : generateToken();
      const wasHost = room.hostToken === offlinePlayer.token;

      offlinePlayer.token = token;
      offlinePlayer.socketId = socket.id;
      offlinePlayer.name = cleanName(payload.name, offlinePlayer.name);
      offlinePlayer.avatar = String(payload.avatar || offlinePlayer.avatar).slice(0, 4);
      offlinePlayer.connected = true;
      if (room.phase === "lobby") offlinePlayer.ready = false;
      if (wasHost) room.hostToken = token;

      socket.join(code);
      console.log(`${offlinePlayer.name} took over offline seat ${offlinePlayer.seat} in room ${code}`);

      const baseView = room.game ? getPlayerView(room, offlinePlayer.token) : null;
      const gameView = baseView
        ? {
            ...baseView,
            isSpectator: false,
            spectatorCount: room.spectators.length,
            playerTricksWon: recordPlayerTrickIfNeeded(room, baseView),
          }
        : null;

      cb({
        ok: true,
        code,
        playerToken: token,
        seat: offlinePlayer.seat,
        isSpectator: false,
        room: getPublicRoom(room),
        game: gameView,
      });
      broadcastRoom(room);
      if (gameView) socket.emit("game_update", gameView);
      return;
    }

    // 4. All 4 seats are occupied & online -> join as unlimited Spectator (no cards visible)
    detachSocketFromOldRoom(socket);
    const spectator = {
      token: incomingToken.length >= 16 ? incomingToken : generateToken(),
      socketId: socket.id,
      name: cleanName(payload.name, "Spectator"),
      avatar: String(payload.avatar || "👁").slice(0, 4),
      connected: true,
    };

    room.spectators.push(spectator);
    socket.join(code);
    console.log(`${spectator.name} joined room ${code} as SPECTATOR`);

    const specView = getSpectatorView(room);
    cb({
      ok: true,
      code,
      playerToken: spectator.token,
      seat: null,
      isSpectator: true,
      room: getPublicRoom(room),
      game: specView,
    });
    broadcastRoom(room);
    if (specView) socket.emit("game_update", specView);
  });

  // TOGGLE READY STATUS
  socket.on("toggle_ready", (callback) => {
    const cb = safeCb(callback);
    const found = findPlayerRoom(socket.id);
    if (!found) return cb({ ok: false, error: "You are not in a room." });

    const { room, player } = found;
    if (room.phase !== "lobby") {
      return cb({ ok: false, error: "Game already started." });
    }

    player.ready = !player.ready;
    broadcastRoom(room);
    cb({ ok: true, ready: player.ready });
  });

  // START MATCH (Host only, all 4 ready & connected)
  socket.on("start_game", (callback) => {
    const cb = safeCb(callback);
    const found = findPlayerRoom(socket.id);
    if (!found) return cb({ ok: false, error: "You are not in a room." });

    const { room, player } = found;
    if (player.token !== room.hostToken) {
      return cb({ ok: false, error: "Only the host can start the game." });
    }
    if (room.players.length !== 4) {
      return cb({ ok: false, error: "Need 4 players to start." });
    }
    if (!room.players.every((p) => p.ready && p.connected)) {
      return cb({ ok: false, error: "All 4 players must be ready and online." });
    }

    launchMatch(room);
    console.log(`Room ${room.code}: Match started!`);
    cb({ ok: true });
  });

  // HAKEM CHOOSES TRUMP SUIT
  socket.on("select_trump", (payload = {}, callback) => {
    const cb = safeCb(callback);
    const found = findPlayerRoom(socket.id);
    if (!found) return cb({ ok: false, error: "Only players can select trump." });

    const { room, player } = found;
    if (!room.game) return cb({ ok: false, error: "No active game." });

    const res = selectTrump(room.game, player.seat, payload.suit);
    if (!res.ok) return cb(res);

    io.to(room.code).emit("trump_declared", {
      suit: res.trumpSuit,
      hakemSeat: room.game.hakemSeat,
      hakemName: player.name,
    });
    broadcastGameState(room);
    console.log(`Room ${room.code}: Trump declared as ${res.trumpSuit}`);
    cb({ ok: true });
  });

  // PLAY A CARD
  socket.on("play_card", (payload = {}, callback) => {
    const cb = safeCb(callback);
    const found = findPlayerRoom(socket.id);
    if (!found) return cb({ ok: false, error: "Spectators cannot play cards." });

    const { room, player } = found;
    const game = room.game;
    if (!game) return cb({ ok: false, error: "No active game." });

    const res = playCard(game, player.seat, payload.cardId);
    if (!res.ok) return cb(res);

    broadcastGameState(room);
    cb({ ok: true });

    if (res.trickComplete) {
      if (game.timers.trick) {
        clearTimeout(game.timers.trick);
        game.timers.trick = null;
      }
      game.timers.trick = setTimeout(() => {
        if (!rooms.has(room.code) || room.game !== game) return;
        finishTrick(room);
        broadcastGameState(room);
      }, RULES.TRICK_CLEAR_DELAY_MS);
    }
  });

  // START NEXT HAND (after hand_over)
  socket.on("next_hand", (callback) => {
    const cb = safeCb(callback);
    const found = findPlayerRoom(socket.id);
    if (!found) return cb({ ok: false, error: "You are not in a room." });

    const { room, player } = found;
    if (!room.game || room.game.phase !== "hand_over") {
      return cb({ ok: false, error: "Hand is not over yet." });
    }
    if (player.token !== room.hostToken) {
      return cb({ ok: false, error: "Only the host can start the next hand." });
    }

    startNextHand(room.game);
    broadcastGameState(room);
    cb({ ok: true });
  });

  // PLAY AGAIN / REMATCH (after match_over)
  socket.on("rematch", (callback) => {
    const cb = safeCb(callback);
    const found = findPlayerRoom(socket.id);
    if (!found) return cb({ ok: false, error: "You are not in a room." });

    const { room, player } = found;
    if (!room.game || room.game.phase !== "match_over") {
      return cb({ ok: false, error: "Match is not over yet." });
    }
    if (player.token !== room.hostToken) {
      return cb({ ok: false, error: "Only the host can start a rematch." });
    }

    launchMatch(room);
    cb({ ok: true });
  });

  // LEAVE ROOM (player or spectator)
  socket.on("leave_room", (callback) => {
    const cb = safeCb(callback);

    const foundSpectator = findSpectatorRoom(socket.id);
    if (foundSpectator) {
      const { room, spectator } = foundSpectator;
      socket.leave(room.code);
      room.spectators = ensureSpectators(room).filter(
        (s) => s.socketId !== spectator.socketId
      );
      broadcastRoom(room);
      return cb({ ok: true });
    }

    const found = findPlayerRoom(socket.id);
    if (!found) return cb({ ok: true });

    const { room, player } = found;
    socket.leave(room.code);
    room.players = room.players.filter((p) => p.token !== player.token);

    if (room.players.length === 0) {
      if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
      if (room.game) clearGameTimers(room.game);
      rooms.delete(room.code);
      console.log(`Room ${room.code} closed (empty).`);
    } else {
      if (room.hostToken === player.token) {
        room.hostToken = room.players[0].token;
      }
      if (room.game) {
        clearGameTimers(room.game);
        resetTrickTracker(room);
        room.game = null;
        room.phase = "lobby";
        room.players.forEach((p) => (p.ready = false));
        io.to(room.code).emit("returned_to_lobby", {
          reason: `${player.name} left the table.`,
        });
      }
      broadcastRoom(room);
    }

    cb({ ok: true });
  });

  // HANDLE DISCONNECT
  socket.on("disconnect", () => {
    console.log("Client disconnected:", socket.id);

    const foundSpectator = findSpectatorRoom(socket.id);
    if (foundSpectator) {
      const { room, spectator } = foundSpectator;
      room.spectators = ensureSpectators(room).filter(
        (s) => s.socketId !== spectator.socketId
      );
      broadcastRoom(room);
      return;
    }

    const found = findPlayerRoom(socket.id);
    if (!found) return;

    const { room, player } = found;
    player.connected = false;
    broadcastRoom(room);

    const anyoneOnline = room.players.some((p) => p.connected);
    if (!anyoneOnline && !room.cleanupTimer) {
      room.cleanupTimer = setTimeout(() => {
        if (room.game) clearGameTimers(room.game);
        rooms.delete(room.code);
        console.log(`Room ${room.code} expired (all players offline).`);
      }, 15 * 60 * 1000);
    }
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Hokm Royale server running on port ${PORT}`);
});