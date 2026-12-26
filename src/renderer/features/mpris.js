class MprisFeature extends Feature {
  get featureKey() {
    return "features.mpris";
  }
  get settingsCategory() {
    return "playback";
  }
  get settingsLabel() {
    return "MPRIS Integration";
  }

  constructor() {
    super();
    this.unsubscribePlayback = null;
    this.boundMedia = null;
    this.lastMeta = null;
    this.handleMediaSeeked = null;
    this.handleMediaState = null;
  }

  _bindMedia(media) {
    if (this.boundMedia === media) return;
    this._unbindMedia();
    if (!media) return;
    this.boundMedia = media;
    this.handleMediaSeeked = () => {
      window.postMessage(
        {
          source: "sclient-mpris-seeked",
          data: {
            position: media.currentTime || 0,
            duration: media.duration || 0,
            isPlaying: !media.paused,
            rate: media.playbackRate || 1,
          },
        },
        "*",
      );
    };
    this.handleMediaState = () => {
      if (!this.lastMeta) return;
      window.postMessage(
        {
          source: "sclient-mpris-update",
          data: {
            ...this.lastMeta,
            isPlaying: !media.paused,
            position: media.currentTime || 0,
            duration: media.duration || this.lastMeta.duration || 0,
            volume: media.volume ?? 1,
            rate: media.playbackRate || 1,
          },
        },
        "*",
      );
    };
    media.addEventListener("seeked", this.handleMediaSeeked);
    media.addEventListener("play", this.handleMediaState);
    media.addEventListener("pause", this.handleMediaState);
    media.addEventListener("ratechange", this.handleMediaState);
  }

  _unbindMedia() {
    const media = this.boundMedia;
    if (media) {
      if (this.handleMediaSeeked) {
        media.removeEventListener("seeked", this.handleMediaSeeked);
      }
      if (this.handleMediaState) {
        media.removeEventListener("play", this.handleMediaState);
        media.removeEventListener("pause", this.handleMediaState);
        media.removeEventListener("ratechange", this.handleMediaState);
      }
    }
    this.boundMedia = null;
    this.handleMediaSeeked = null;
    this.handleMediaState = null;
  }

  init() {
    if (this.enabled) return;
    super.init();
    this.unsubscribePlayback = onPlaybackChange((evt) => {
      if (evt.type === "none") {
        this._unbindMedia();
        this.lastMeta = null;
        return;
      }

      const media = getActiveMedia();
      this._bindMedia(media);

      const artwork =
        evt.trackData && evt.trackData.artwork_url
          ? evt.trackData.artwork_url.replace(
              /-(t50x50|badge|large|t120x120)\.(jpg|png)/i,
              "-t500x500.$2",
            )
          : "";
      const meta = {
        title: evt.trackData ? evt.trackData.title : "",
        artist: evt.trackData ? getArtistFromTrack(evt.trackData) : "",
        artwork,
        duration: evt.duration,
        songUrl: evt.songUrl || "",
      };
      this.lastMeta = meta;
      window.postMessage(
        {
          source: "sclient-mpris-update",
          data: {
            ...meta,
            isPlaying: evt.isPlaying,
            position: evt.position,
            volume: media?.volume ?? 1,
            rate: media?.playbackRate || 1,
          },
        },
        "*",
      );
    });

    const onCommand = (event) => {
      if (
        event.source !== window ||
        !event.data ||
        event.data.source !== "sclient-mpris-command"
      )
        return;
      const data = event.data.data;
      if (data) playerCommand(data);
    };
    this.on(window, "message", onCommand);
  }

  destroy() {
    this._unbindMedia();
    this.lastMeta = null;
    if (this.unsubscribePlayback) {
      this.unsubscribePlayback();
      this.unsubscribePlayback = null;
    }
    super.destroy();
  }
}

const MPRIS_FEATURE = new MprisFeature();
FEATURES.push(MPRIS_FEATURE);
