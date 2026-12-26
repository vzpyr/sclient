const { ipcRenderer, webFrame } = require("electron");

const ENDPOINTS = [
  "api-v2.soundcloud.com/resolve",
  "api-v2.soundcloud.com/tracks",
  "api-v2.soundcloud.com/playlists",
  "api-v2.soundcloud.com/media",
];

const proxyCfg = ipcRenderer.sendSync("get-proxy-config");

if (proxyCfg.enabled && proxyCfg.url && proxyCfg.url.startsWith("http")) {
  webFrame.executeJavaScript(`
(function() {
  var proxyUrl = '${proxyCfg.url}'
  var endpoints = ${JSON.stringify(ENDPOINTS)}

  var origFetch = window.fetch
  window.fetch = function() {
    var url = typeof arguments[0] === 'string' ? arguments[0] : (arguments[0] instanceof URL ? arguments[0].href : (arguments[0] && arguments[0].url || ''))
    if (endpoints.some(function(d) { return url.indexOf(d) !== -1 })) {
      var p = new URL(proxyUrl)
      p.searchParams.set('url', url)
      if (typeof arguments[0] === 'string' || arguments[0] instanceof URL) arguments[0] = p.toString()
      else if (arguments[0] instanceof Request) arguments[0] = new Request(p.toString(), arguments[0])
    }
    return origFetch.apply(this, arguments)
  }

  var origOpen = XMLHttpRequest.prototype.open
  XMLHttpRequest.prototype.open = function(method, url) {
    var f = typeof url === 'string' ? url : (url instanceof URL ? url.href : '')
    if (f && endpoints.some(function(d) { return f.indexOf(d) !== -1 })) {
      var p = new URL(proxyUrl)
      p.searchParams.set('url', f)
      f = p.toString()
    }
    arguments[1] = f
    return origOpen.apply(this, arguments)
  }
})()`);
}

webFrame.executeJavaScript(`
(function() {
  if (typeof NavigatorUAData !== 'undefined' && NavigatorUAData.prototype) {
    function sanitizeBrands(brands) {
      if (!Array.isArray(brands)) return brands;
      var filtered = brands.filter(function(b) {
        return b && b.brand !== 'Electron' && b.brand !== 'sclient' && b.brand !== 'SClient';
      });
      if (!filtered.some(function(b) { return b && b.brand === 'Google Chrome'; })) {
        var chromiumBrand = filtered.find(function(b) { return b && b.brand === 'Chromium'; });
        var version = chromiumBrand ? chromiumBrand.version : '134';
        filtered.push({ brand: 'Google Chrome', version: version });
      }
      return filtered;
    }

    var origDesc = Object.getOwnPropertyDescriptor(NavigatorUAData.prototype, 'brands');
    if (origDesc && typeof origDesc.get === 'function') {
      Object.defineProperty(NavigatorUAData.prototype, 'brands', {
        get: function() {
          return sanitizeBrands(origDesc.get.call(this));
        },
        configurable: true,
        enumerable: true
      });
    }

    var origHighEntropy = NavigatorUAData.prototype.getHighEntropyValues;
    if (typeof origHighEntropy === 'function') {
      NavigatorUAData.prototype.getHighEntropyValues = async function(...args) {
        var res = await origHighEntropy.apply(this, args);
        if (res && Array.isArray(res.brands)) {
          res.brands = sanitizeBrands(res.brands);
        }
        return res;
      };
    }
  }
})()`);

window.addEventListener("message", (event) => {
  if (event.source !== window) return;
  if (!event.data || event.data.source !== "sclient-bridge") return;

  const { action, cmd, args, callbackId } = event.data;
  if (action !== "invoke") return;

  ipcRenderer
    .invoke(cmd, args)
    .then((result) => {
      window.postMessage(
        { source: "sclient-bridge-reply", callbackId, success: true, result },
        "*",
      );
    })
    .catch((err) => {
      window.postMessage(
        {
          source: "sclient-bridge-reply",
          callbackId,
          success: false,
          error: err.message,
        },
        "*",
      );
    });
});

ipcRenderer.on("download_progress", (_event, data) => {
  window.postMessage(
    { source: "sclient-bridge-event", event: "download_progress", data },
    "*",
  );
});

window.addEventListener("message", (event) => {
  if (event.source !== window || !event.data) return;
  if (event.data && event.data.source === "sclient-mini-update") {
    ipcRenderer.send("mini_update", event.data.data);
  } else if (event.data && event.data.source === "sclient-mini-visualizer") {
    ipcRenderer.send("mini_visualizer", event.data.data);
  } else if (event.data && event.data.source === "sclient-mini-time") {
    ipcRenderer.send("mini_time", event.data.data);
  } else if (event.data && event.data.source === "sclient-mini-toggle") {
    ipcRenderer.send("toggle_miniplayer");
  } else if (event.data && event.data.source === "sclient-mpris-update") {
    ipcRenderer.send("mpris_update", event.data.data);
  } else if (event.data && event.data.source === "sclient-mpris-seeked") {
    ipcRenderer.send("mpris_seeked", event.data.data);
  }
});

ipcRenderer.on("mini_action", (_event, action) => {
  window.postMessage({ source: "sclient-mini-action", action }, "*");
});

ipcRenderer.on("mpris_command", (_event, data) => {
  window.postMessage({ source: "sclient-mpris-command", data }, "*");
});

window.addEventListener("load", () => {
  setTimeout(() => {
    if (document.documentElement)
      document.documentElement.classList.add("sclient-loaded");
    setTimeout(() => {
      if (document.documentElement)
        document.documentElement.classList.add("sclient-ready");
    }, 1000);
  }, 500);
});

let lastThemeIsLight = null;
const sendThemeUpdate = () => {
  const isLight = Boolean(
    (document.body && document.body.classList.contains("theme-light")) ||
    (document.documentElement &&
      document.documentElement.classList.contains("theme-light")),
  );
  if (isLight !== lastThemeIsLight) {
    lastThemeIsLight = isLight;
    ipcRenderer.send("soundcloud_theme_change", { isLight });
  }
};

let bodyObserved = false;
const attachBodyObserver = () => {
  if (document.body && !bodyObserved) {
    bodyObserved = true;
    themeObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ["class"],
    });
    sendThemeUpdate();
  }
};

const themeObserver = new MutationObserver(() => {
  attachBodyObserver();
  sendThemeUpdate();
});

if (document.documentElement) {
  themeObserver.observe(document.documentElement, {
    childList: true,
    attributes: true,
    attributeFilter: ["class"],
  });
}

if (document.readyState === "loading") {
  window.addEventListener("DOMContentLoaded", attachBodyObserver);
} else {
  attachBodyObserver();
}
