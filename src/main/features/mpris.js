const Player = require("mpris-service");

let player = null;
let positionAnchorMicros = 0;
let positionAnchorAtMs = 0;
let durationMicrosState = 0;
let isPlayingState = false;
let playbackRateState = 1;
let lastMetadataKey = "";
let lastVolume = null;

function getCurrentPositionMicros() {
  let pos = positionAnchorMicros;
  if (isPlayingState && positionAnchorAtMs > 0) {
    const elapsedMs = Date.now() - positionAnchorAtMs;
    if (elapsedMs > 0) {
      pos += Math.floor(elapsedMs * 1000 * playbackRateState);
    }
  }
  if (pos < 0) pos = 0;
  if (durationMicrosState > 0 && pos > durationMicrosState) {
    pos = durationMicrosState;
  }
  return pos;
}

function setPositionAnchor(micros, playing, rate) {
  const clamped = Math.max(0, Math.floor(micros || 0));
  positionAnchorMicros =
    durationMicrosState > 0 ? Math.min(clamped, durationMicrosState) : clamped;
  positionAnchorAtMs = Date.now();
  if (typeof playing === "boolean") isPlayingState = playing;
  if (typeof rate === "number" && Number.isFinite(rate) && rate > 0) {
    playbackRateState = rate;
  }
}

function init({ ipcMain, win, scView }) {
  player = Player({
    name: "sclient",
    identity: "SClient",
    supportedUriSchemes: ["https"],
    supportedMimeTypes: ["audio/mpeg"],
    supportedInterfaces: ["player"],
  });

  player.canGoNext = true;
  player.canGoPrevious = true;
  player.canPlay = true;
  player.canPause = true;
  player.canSeek = true;
  player.canControl = true;
  player.playbackStatus = "Stopped";

  player.getPosition = getCurrentPositionMicros;

  function sendToRenderer(action) {
    const target =
      scView && !scView.webContents.isDestroyed()
        ? scView.webContents
        : win && !win.isDestroyed()
          ? win.webContents
          : null;
    if (target) {
      target.send("mpris_command", action);
    }
  }

  player.on("play", () => sendToRenderer("play"));
  player.on("pause", () => sendToRenderer("pause"));
  player.on("playpause", () => sendToRenderer("playpause"));
  player.on("stop", () => sendToRenderer("stop"));
  player.on("next", () => sendToRenderer("next"));
  player.on("previous", () => sendToRenderer("previous"));

  player.on("seek", (offset) => {
    const nextPos = Math.max(0, getCurrentPositionMicros() + offset);
    setPositionAnchor(nextPos);
    sendToRenderer({
      action: "seek",
      offsetMicros: offset,
    });
    player.seeked(positionAnchorMicros);
  });

  player.on("position", (args) => {
    const nextPos = Math.max(0, args.position);
    setPositionAnchor(nextPos);
    sendToRenderer({
      action: "setPosition",
      positionMicros: args.position,
    });
    player.seeked(positionAnchorMicros);
  });

  player.on("volume", (volume) => {
    sendToRenderer({
      action: "volume",
      volume,
    });
  });

  ipcMain.on("mpris_seeked", (_e, data) => {
    if (!player || !data) return;
    if (typeof data.duration === "number" && data.duration >= 0) {
      durationMicrosState = Math.floor(data.duration * 1000000);
    }
    const positionMicros = Math.floor((data.position || 0) * 1000000);
    setPositionAnchor(positionMicros, data.isPlaying, data.rate);
    player.seeked(positionAnchorMicros);
  });

  ipcMain.on("mpris_update", (_e, data) => {
    if (!player) return;

    const {
      title,
      artist,
      artwork,
      isPlaying,
      position,
      duration,
      songUrl,
      rate,
    } = data;

    const nextStatus = isPlaying ? "Playing" : "Paused";
    if (player.playbackStatus !== nextStatus) {
      player.playbackStatus = nextStatus;
    }

    const durationMicros = Math.floor((duration || 0) * 1000000);
    durationMicrosState = durationMicros;

    const positionMicros = Math.floor((position || 0) * 1000000);
    setPositionAnchor(positionMicros, Boolean(isPlaying), rate);

    const metadataKey = JSON.stringify([
      durationMicros,
      artwork || "",
      title || "",
      artist || "",
      songUrl || "",
    ]);
    if (metadataKey !== lastMetadataKey) {
      lastMetadataKey = metadataKey;
      player.metadata = {
        "mpris:trackid": player.objectPath("track/now"),
        "mpris:length": durationMicros,
        "mpris:artUrl": artwork || "",
        "xesam:title": title || "",
        "xesam:artist": [artist || ""],
        "xesam:url": songUrl || "",
      };
    }

    const volume = data.volume != null ? data.volume : 1;
    if (volume !== lastVolume) {
      lastVolume = volume;
      player.volume = volume;
    }
  });
}

function stop() {
  if (player) {
    player.playbackStatus = "Stopped";
    player = null;
  }
  positionAnchorMicros = 0;
  positionAnchorAtMs = 0;
  durationMicrosState = 0;
  isPlayingState = false;
  playbackRateState = 1;
  lastMetadataKey = "";
  lastVolume = null;
}

function register({ ipcMain, win }) {
  init({ ipcMain, win });
}

module.exports = { init, stop, register };
