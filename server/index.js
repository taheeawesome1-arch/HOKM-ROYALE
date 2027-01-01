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

function getPublicRoom(room) {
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
    allReady:
      room.players.length === 4 &&
      room.players.every((p) => p.ready && p.connected),
  };
}

function broadcastRoom(room) {
  io.to(room.code).emit("room_update", getPublicRoom(room));
}

// Sends each player their OWN private view (opponents' hands stay hidden!)
function broadcastGameState(room) {
  if (!room.game) return;
  for (const player of room.players) {
    if (player.connected && player.socketId) {
      io.to(player.socketId).emit("game_update", getPlayerView(room, player.token));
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

function detachSocketFromOldRoom(socket) {
  const found = findPlayerRoom(socket.id);
  if (!found) return;
  const { room, player } = found;
  socket.leave(room.code);
  player.connected = false;
  broadcastRoom(room);
}

function launchMatch(room) {
  if (room.game) clearGameTimers(room.game);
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
  console.log("Player connected:", socket.id);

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
      game: null,
      cleanupTimer: null,
    };

    rooms.set(code, room);
    socket.join(code);
    console.log(`Room ${code} created by ${player.name} (First to ${targetScore})`);

    cb({
      ok: true,
      code,
      playerToken: token,
      seat: player.seat,
      room: getPublicRoom(room),
      game: null,
    });
    broadcastRoom(room);
  });

  // JOIN (OR RECONNECT TO) A ROOM
  socket.on("join_room", (payload = {}, callback) => {
    const cb = safeCb(callback);
    const code = String(payload.code || "").trim().toUpperCase();
    const room = rooms.get(code);

    if (!room) {
      return cb({ ok: false, error: "Room not found. Check the 6-character code." });
    }

    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }

    const incomingToken =
      typeof payload.playerToken === "string" ? payload.playerToken : "";
    const existing = incomingToken
      ? room.players.find((p) => p.token === incomingToken)
      : null;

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

      const gameView = room.game ? getPlayerView(room, existing.token) : null;
      cb({
        ok: true,
        code,
        playerToken: existing.token,
        seat: existing.seat,
        reconnected: true,
        room: getPublicRoom(room),
        game: gameView,
      });
      broadcastRoom(room);
      if (gameView) socket.emit("game_update", gameView);
      return;
    }

    if (room.players.length >= 4) {
      return cb({ ok: false, error: "This room is already full (4/4 players)." });
    }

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

    cb({
      ok: true,
      code,
      playerToken: token,
      seat,
      room: getPublicRoom(room),
      game: null,
    });
    broadcastRoom(room);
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
    if (!found) return cb({ ok: false, error: "You are not in a room." });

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
    if (!found) return cb({ ok: false, error: "You are not in a room." });

    const { room, player } = found;
    const game = room.game;
    if (!game) return cb({ ok: false, error: "No active game." });

    const res = playCard(game, player.seat, payload.cardId);
    if (!res.ok) return cb(res);

    // Immediately show the played card to everyone
    broadcastGameState(room);
    cb({ ok: true });

    // If that was the 4th card, pause briefly so everyone sees the winning trick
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

  // LEAVE ROOM
  socket.on("leave_room", (callback) => {
    const cb = safeCb(callback);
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
      // If someone leaves mid-game, safely return remaining players to lobby
      if (room.game) {
        clearGameTimers(room.game);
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

  // HANDLE DISCONNECT (reserve seat & cards so they can reconnect!)
  socket.on("disconnect", () => {
    console.log("Player disconnected:", socket.id);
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