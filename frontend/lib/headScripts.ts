export const CONSENT_MODE_INIT_SCRIPT = `
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}

  var defaultConsent = {
    'analytics_storage': 'denied',
    'ad_storage': 'denied',
    'ad_user_data': 'denied',
    'ad_personalization': 'denied'
  };

  try {
    var saved = localStorage.getItem('cookies_consent');
    if (saved) {
      var parsed = JSON.parse(saved);
      var maxAgeMs = 365 * 24 * 60 * 60 * 1000;
      if (
        parsed &&
        typeof parsed === 'object' &&
        typeof parsed.updatedAt === 'number' &&
        parsed.updatedAt > 0 &&
        Date.now() - parsed.updatedAt <= maxAgeMs
      ) {
        if (parsed.analytics === true) defaultConsent.analytics_storage = 'granted';
        if (parsed.advertising === true) {
          defaultConsent.ad_storage = 'granted';
          defaultConsent.ad_user_data = 'granted';
          defaultConsent.ad_personalization = 'granted';
        }
      }
    }
  } catch(e) {}

  gtag('consent', 'default', defaultConsent);
`;

export const THEME_INITIALIZER_SCRIPT = `
  (function() {
    var savedTheme = null;
    try { savedTheme = localStorage.getItem('theme'); } catch(e) {}
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    function updateThemeMeta(isDark) {
      var apply = function() {
        var color = isDark ? '#0a0d14' : '#ffffff';
        var metas = document.querySelectorAll('meta[name="theme-color"]');
        for (var i = 0; i < metas.length; i++) {
          metas[i].setAttribute('content', color);
        }
      };
      if (typeof window.addEventListener === 'function' && document.readyState !== 'complete') {
        window.addEventListener('load', function() {
          if (typeof window.setTimeout === 'function') {
            window.setTimeout(apply, 0);
          } else {
            apply();
          }
        }, { once: true });
      } else {
        apply();
      }
    }
    function applyTheme(isDark) {
      if (isDark) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
      updateThemeMeta(isDark);
    }
    if (savedTheme === 'dark') {
      applyTheme(true);
    } else if (savedTheme === 'light') {
      applyTheme(false);
    } else {
      applyTheme(mq.matches);
    }
    if (mq.addEventListener) {
      mq.addEventListener('change', function(e) {
        var currentSaved = null;
        try { currentSaved = localStorage.getItem('theme'); } catch(err) {}
        if (currentSaved !== 'dark' && currentSaved !== 'light') {
          applyTheme(e.matches);
        }
      });
    }
  })();
`;
