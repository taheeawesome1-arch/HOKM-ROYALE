import { useEffect, useRef, useState } from "react";
import { socket } from "./socket";
import GameTable from "./components/GameTable";
import "./App.css";

// Easy customization: add, remove, or swap avatar emojis here anytime!
const AVATARS = ["👑", "🦁", "🦅", "🐅", "💎", "🌙", "🔥", "⚔️"];

const getSaved = (key, fallback = "") => sessionStorage.getItem(key) || fallback;

function getInviteCodeFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return (params.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
}

function getLobbyStatus(room) {
  if (room.allReady) return "Full house in Majeed Bagh — ready to deal!";
  switch (room.playerCount) {
    case 1:
      return "Rolling out the rug in Majeed Bagh...";
    case 2:
      return "Half the table is here — bring the chai.";
    case 3:
      return "One last seat left on the rug!";
    case 4:
      return "Everyone's here — hit I'm Ready!";
    default:
      return "Waiting for players...";
  }
}

function App() {
  const [connected, setConnected] = useState(socket.connected);
  const [showEntry, setShowEntry] = useState(() => Boolean(getInviteCodeFromUrl() || getSaved("hokm_room")));
  const [name, setName] = useState(() => getSaved("hokm_name"));
  const [avatar, setAvatar] = useState(() => getSaved("hokm_avatar", "👑"));
  const [joinCode, setJoinCode] = useState(() => getInviteCodeFromUrl());
  const [targetScore, setTargetScore] = useState(7);
  const [room, setRoom] = useState(null);
  const [game, setGame] = useState(null);
  const [mySeat, setMySeat] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState("");
  const [busy, setBusy] = useState(false);
  const [trumpBanner, setTrumpBanner] = useState(null);
  const bannerTimerRef = useRef(null);

  useEffect(() => {
    function onConnect() {
      setConnected(true);
      const savedRoom = getSaved("hokm_room");
      const savedToken = getSaved("hokm_token");
      if (savedRoom && savedToken) {
        socket.emit(
          "join_room",
          {
            code: savedRoom,
            playerToken: savedToken,
            name: getSaved("hokm_name"),
            avatar: getSaved("hokm_avatar", "👑"),
          },
          (res) => {
            if (res?.ok) {
              setRoom(res.room);
              setMySeat(res.seat);
              setGame(res.game || null);
              setShowEntry(true);
              setError("");
            } else {
              sessionStorage.removeItem("hokm_room");
              setRoom(null);
              setGame(null);
              setMySeat(null);
            }
          }
        );
      }
    }

    function onDisconnect() {
      setConnected(false);
    }

    function onRoomUpdate(updatedRoom) {
      setRoom(updatedRoom);
    }

    function onGameUpdate(updatedGame) {
      setGame(updatedGame);
      if (updatedGame?.mySeat !== undefined) {
        setMySeat(updatedGame.mySeat);
      }
      setError("");
    }

    function onTrumpDeclared(data) {
      setTrumpBanner(data);
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = setTimeout(() => {
        setTrumpBanner(null);
      }, 2600);
    }

    function onReturnedToLobby(data) {
      setGame(null);
      setTrumpBanner(null);
      setNotice(data?.reason || "Returned to the lobby.");
    }

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("room_update", onRoomUpdate);
    socket.on("game_update", onGameUpdate);
    socket.on("trump_declared", onTrumpDeclared);
    socket.on("returned_to_lobby", onReturnedToLobby);

    if (socket.connected) {
      onConnect();
    }

    return () => {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("room_update", onRoomUpdate);
      socket.off("game_update", onGameUpdate);
      socket.off("trump_declared", onTrumpDeclared);
      socket.off("returned_to_lobby", onReturnedToLobby);
    };
  }, []);

  function saveProfile(cleanName, chosenAvatar) {
    sessionStorage.setItem("hokm_name", cleanName);
    sessionStorage.setItem("hokm_avatar", chosenAvatar);
  }

  function handleCreateRoom() {
    setError("");
    setNotice("");
    const cleanName = name.trim();
    if (!cleanName) {
      setError("Enter your name first.");
      return;
    }

    setBusy(true);
    saveProfile(cleanName, avatar);

    socket.emit(
      "create_room",
      {
        name: cleanName,
        avatar,
        targetScore,
        playerToken: getSaved("hokm_token"),
      },
      (res) => {
        setBusy(false);
        if (!res?.ok) {
          setError(res?.error || "Could not create room.");
          return;
        }
        sessionStorage.setItem("hokm_token", res.playerToken);
        sessionStorage.setItem("hokm_room", res.code);
        setRoom(res.room);
        setGame(null);
        setMySeat(res.seat);
        window.history.replaceState({}, "", `?room=${res.code}`);
      }
    );
  }

  function handleJoinRoom(e) {
    e.preventDefault();
    setError("");
    setNotice("");
    const cleanName = name.trim();
    const cleanCode = joinCode.trim().toUpperCase();

    if (!cleanName) {
      setError("Enter your name first.");
      return;
    }
    if (cleanCode.length !== 6) {
      setError("Room code must be 6 characters.");
      return;
    }

    setBusy(true);
    saveProfile(cleanName, avatar);

    socket.emit(
      "join_room",
      {
        code: cleanCode,
        name: cleanName,
        avatar,
        playerToken: getSaved("hokm_token"),
      },
      (res) => {
        setBusy(false);
        if (!res?.ok) {
          setError(res?.error || "Could not join room.");
          return;
        }
        sessionStorage.setItem("hokm_token", res.playerToken);
        sessionStorage.setItem("hokm_room", res.code);
        setRoom(res.room);
        setGame(res.game || null);
        setMySeat(res.seat);
        window.history.replaceState({}, "", `?room=${res.code}`);
      }
    );
  }

  function handleToggleReady() {
    setError("");
    setNotice("");
    socket.emit("toggle_ready", (res) => {
      if (!res?.ok) setError(res?.error || "Could not update ready status.");
    });
  }

  function handleStartGame() {
    setError("");
    setNotice("");
    socket.emit("start_game", (res) => {
      if (!res?.ok) setError(res?.error || "Could not start the game.");
    });
  }

  function handleSelectTrump(suit) {
    setError("");
    socket.emit("select_trump", { suit }, (res) => {
      if (!res?.ok) setError(res?.error || "Could not select trump.");
    });
  }

  function handlePlayCard(cardId, onFail) {
    setError("");
    socket.emit("play_card", { cardId }, (res) => {
      if (!res?.ok) {
        setError(res?.error || "Could not play that card.");
        onFail?.();
      }
    });
  }

  function handleNextHand() {
    setError("");
    socket.emit("next_hand", (res) => {
      if (!res?.ok) setError(res?.error || "Could not start next hand.");
    });
  }

  function handleRematch() {
    setError("");
    socket.emit("rematch", (res) => {
      if (!res?.ok) setError(res?.error || "Could not start rematch.");
    });
  }

  function handleLeaveRoom() {
    setError("");
    setNotice("");
    socket.emit("leave_room", () => {
      sessionStorage.removeItem("hokm_room");
      setRoom(null);
      setGame(null);
      setMySeat(null);
      setTrumpBanner(null);
      setJoinCode("");
      window.history.replaceState({}, "", window.location.pathname);
    });
  }

  async function handleCopy(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(""), 1800);
    } catch {
      setNotice(`Copy this manually: ${text}`);
    }
  }

  const myPlayer = room && mySeat !== null ? room.players[mySeat] : null;

  // LIVE GAME VIEW
  if (room && game) {
    return (
      <GameTable
        room={room}
        game={game}
        mySeat={mySeat}
        isHost={Boolean(myPlayer?.isHost)}
        trumpBanner={trumpBanner}
        error={error}
        onSelectTrump={handleSelectTrump}
        onPlayCard={handlePlayCard}
        onNextHand={handleNextHand}
        onRematch={handleRematch}
        onLeaveRoom={handleLeaveRoom}
      />
    );
  }

  // FIRST SCREEN: QUOTE + PLAY HERE ONLY (WITH PLAYING CARDS BACKGROUND)
  if (!room && !showEntry) {
    return (
      <div
        className="app-shell"
        style={{
          minHeight: "100vh",
          background:
            "linear-gradient(rgba(0, 0, 0, 0.58), rgba(0, 0, 0, 0.68)), url('/intro-bg.jpg') center / cover no-repeat",
        }}
      >
        <main
          className="main-area"
          style={{
            minHeight: "100vh",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            padding: "24px",
            gap: "28px",
          }}
        >
          <p
            style={{
              fontSize: "clamp(1.6rem, 3.6vw, 2.8rem)",
              fontWeight: 700,
              lineHeight: 1.35,
              maxWidth: "760px",
              color: "#f8e4a8",
              textShadow: "0 6px 24px rgba(0,0,0,0.85)",
              margin: 0,
            }}
          >
            “Every hand is a war,
            <br />
            every trick is a victory.”
          </p>

          <button
            type="button"
            className="btn-gold"
            style={{
              padding: "16px 44px",
              fontSize: "1.1rem",
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              boxShadow: "0 10px 28px rgba(0,0,0,0.5)",
            }}
            onClick={() => setShowEntry(true)}
          >
            Play Here
          </button>
        </main>
      </div>
    );
  }

  // Rotate seating so YOU sit at the bottom and your PARTNER sits across at the top
  const bottomSeat = mySeat ?? 0;
  const seatLayout = {
    top: (bottomSeat + 2) % 4,
    left: (bottomSeat + 1) % 4,
    right: (bottomSeat + 3) % 4,
    bottom: bottomSeat,
  };

  function renderSeat(seatIndex, roleTag, positionClass) {
    const player = room.players[seatIndex];
    const team = seatIndex % 2 === 0 ? "A" : "B";

    if (!player) {
      return (
        <div
          className={`seat-card empty ${positionClass}`}
          style={{
            background: "rgba(5, 18, 13, 0.84)",
            border: "1px dashed rgba(212, 175, 55, 0.45)",
            backdropFilter: "blur(6px)",
          }}
        >
          <div className="seat-avatar placeholder">?</div>
          <div className="seat-info">
            <span className="seat-name muted">Empty Seat</span>
            <span className={`team-badge team-${team}`}>Team {team}</span>
          </div>
          <span className="seat-status waiting">Waiting...</span>
        </div>
      );
    }

    return (
      <div
        className={`seat-card occupied ${positionClass} ${
          player.ready ? "is-ready" : ""
        } ${!player.connected ? "is-offline" : ""}`}
        style={{
          background: "rgba(5, 18, 13, 0.88)",
          backdropFilter: "blur(6px)",
        }}
      >
        <div className="seat-avatar">
          {player.avatar}
          <span
            className={`conn-dot ${player.connected ? "online" : "offline"}`}
            title={player.connected ? "Online" : "Reconnecting"}
          />
        </div>
        <div className="seat-info">
          <div className="seat-name-row">
            <span className="seat-name">{player.name}</span>
            {player.isHost && <span className="host-tag">HOST</span>}
            {roleTag && <span className="role-tag">{roleTag}</span>}
          </div>
          <span className={`team-badge team-${player.team}`}>
            Team {player.team}
          </span>
        </div>
        <span className={`seat-status ${player.ready ? "ready" : "waiting"}`}>
          {!player.connected ? "Offline" : player.ready ? "Ready ✓" : "Not Ready"}
        </span>
      </div>
    );
  }

  const inviteLink = room ? `${window.location.origin}/?room=${room.code}` : "";

  return (
    <div className="app-shell">
      <div className="bg-pattern" aria-hidden="true" />

      <header className="top-bar">
        <div className="brand">
          <span className="brand-crest">♠</span>
          <div>
            <h1>HOKM ROYALE</h1>
            <p className="tagline">Four Players. Two Teams. One Champion.</p>
          </div>
        </div>
        <div className={`server-pill ${connected ? "ok" : "bad"}`}>
          <span className="pill-dot" />
          {connected ? "Server Online" : "Disconnected"}
        </div>
      </header>

      <main className="main-area">
        {!room ? (
          <section className="glass-panel lobby-entry">
            <div style={{ display: "flex", justifyContent: "flex-start", marginBottom: "8px" }}>
              <button
                type="button"
                className="btn-chip"
                onClick={() => {
                  setError("");
                  setNotice("");
                  setShowEntry(false);
                }}
              >
                ← Back
              </button>
            </div>

            <h2>WELCOME GAMBLERS OF MAJEED BAGH</h2>
            <p className="subtitle">
              Pick your name and emblem, then create a private room or join friends.
            </p>

            <div className="field-group">
              <label htmlFor="player-name">Your Name</label>
              <input
                id="player-name"
                type="text"
                maxLength={18}
                placeholder="e.g. Darius"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="field-group">
              <label>Choose Your Avatar</label>
              <div className="avatar-grid">
                {AVATARS.map((icon) => (
                  <button
                    key={icon}
                    type="button"
                    className={`avatar-choice ${avatar === icon ? "selected" : ""}`}
                    onClick={() => setAvatar(icon)}
                  >
                    {icon}
                  </button>
                ))}
              </div>
            </div>

            <div className="field-group">
              <label>Match Length</label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                <button
                  type="button"
                  className={targetScore === 3 ? "btn-gold" : "btn-outline"}
                  onClick={() => setTargetScore(3)}
                >
                  First to 3
                </button>
                <button
                  type="button"
                  className={targetScore === 7 ? "btn-gold" : "btn-outline"}
                  onClick={() => setTargetScore(7)}
                >
                  First to 7
                </button>
              </div>
            </div>

            <button
              type="button"
              className="btn-gold full-width"
              disabled={!connected || busy}
              onClick={handleCreateRoom}
            >
              {busy ? "Please wait..." : "Create Private Room"}
            </button>

            <div className="divider">
              <span>OR JOIN WITH CODE</span>
            </div>

            <form className="join-row" onSubmit={handleJoinRoom}>
              <input
                type="text"
                maxLength={6}
                placeholder="ABC234"
                value={joinCode}
                onChange={(e) =>
                  setJoinCode(
                    e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "")
                  )
                }
              />
              <button
                type="submit"
                className="btn-outline"
                disabled={!connected || busy}
              >
                Join Room
              </button>
            </form>

            {error && <p className="msg-error">{error}</p>}
            {notice && <p className="msg-notice">{notice}</p>}
          </section>
        ) : (
          <section className="room-stage">
            <div className="glass-panel room-header">
              <div className="code-block">
                <span className="code-label">ROOM CODE</span>
                <span className="code-value">{room.code}</span>
              </div>
              <div className="room-tools">
                <button
                  type="button"
                  className="btn-chip"
                  onClick={() => handleCopy(room.code, "code")}
                >
                  {copied === "code" ? "Copied Code!" : "Copy Code"}
                </button>
                <button
                  type="button"
                  className="btn-chip"
                  onClick={() => handleCopy(inviteLink, "link")}
                >
                  {copied === "link" ? "Link Copied!" : "Copy Invite Link"}
                </button>
                <span className="count-pill">{room.playerCount}/4 Players</span>
              </div>
            </div>

            <div
              className="waiting-table"
              style={{
                background:
                  "linear-gradient(rgba(0, 0, 0, 0.25), rgba(0, 0, 0, 0.25)), url('/rug.jpg') center / cover no-repeat",
                border: "none",
                outline: "none",
                boxShadow: "0 20px 50px rgba(0, 0, 0, 0.55)",
              }}
            >
              <div
                className="table-center-emblem"
                style={{
                  background: "rgba(5, 18, 13, 0.88)",
                  border: "1px solid rgba(212, 175, 55, 0.55)",
                  borderRadius: "18px",
                  padding: "16px 28px",
                  boxShadow: "0 14px 36px rgba(0, 0, 0, 0.6)",
                  backdropFilter: "blur(6px)",
                  textAlign: "center",
                }}
              >
                <span className="emblem-suit">♦ ♠ ♥ ♣</span>
                <span className="emblem-text" style={{ color: "#f8e4a8", fontWeight: 700 }}>
                  {getLobbyStatus(room)}
                </span>
              </div>

              {renderSeat(seatLayout.top, "PARTNER", "pos-top")}
              {renderSeat(seatLayout.left, "", "pos-left")}
              {renderSeat(seatLayout.right, "", "pos-right")}
              {renderSeat(seatLayout.bottom, "YOU", "pos-bottom")}
            </div>

            <div className="room-actions">
              <button
                type="button"
                className={myPlayer?.ready ? "btn-outline" : "btn-gold"}
                onClick={handleToggleReady}
              >
                {myPlayer?.ready ? "Cancel Ready" : "I'm Ready"}
              </button>

              {myPlayer?.isHost && (
                <button
                  type="button"
                  className="btn-gold"
                  disabled={!room.allReady}
                  onClick={handleStartGame}
                >
                  Start Game
                </button>
              )}

              <button
                type="button"
                className="btn-danger"
                onClick={handleLeaveRoom}
              >
                Leave Room
              </button>
            </div>

            {error && <p className="msg-error center">{error}</p>}
            {notice && <p className="msg-notice center">{notice}</p>}
          </section>
        )}
      </main>
    </div>
  );
}

export default App;