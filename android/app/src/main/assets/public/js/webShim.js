/**
 * webShim.js
 * ------------------------------------------------------------------
 * Lets the phone app run as a normal web app (an iPhone home-screen
 * PWA) without any app code changes. In the installed Android app
 * Capacitor provides native plugins on window.Capacitor.Plugins; in
 * a plain browser they don't exist. This file fills in browser
 * versions of the few plugins the app uses, with the same method
 * names and result shapes:
 *   - FirebaseAuthentication -> Firebase web SDK, Google sign-in by redirect
 *   - FirebaseFirestore      -> Firebase web SDK, same users/{uid}/backup/data doc
 *   - Filesystem + Share     -> the iOS share sheet, or a file download
 *   - App                    -> 'resume' when the page becomes visible again
 * Health Connect and app-usage tracking are Android-only and stay unavailable.
 *
 * Loaded as a classic script before main.js. Does nothing inside the native app.
 * ------------------------------------------------------------------
 */
(function () {
  var C = window.Capacitor;
  var isNative = !!(C && typeof C.isNativePlatform === 'function' && C.isNativePlatform());

  // iPhone/iPad (iPadOS reports as a Mac with touch). Turns on css/ios.css and js/ui/iosNav.js.
  // Also runs inside the native iPhone app (Capacitor), so it gets the same look as the web app.
  // ?ios=1 in the URL forces it on for testing in a desktop browser.
  var ua = navigator.userAgent || '';
  var isIOS = (C && typeof C.getPlatform === 'function' && C.getPlatform() === 'ios') ||
    /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || /[?&]ios=1/.test(location.search);
  if (isIOS) {
    document.documentElement.classList.add('ios');
    if (navigator.standalone || isNative) document.documentElement.classList.add('standalone');
  }
  if (isNative) return;
  if (C && C.Plugins && C.Plugins.FirebaseAuthentication) return;

  var SDK = 'https://www.gstatic.com/firebasejs/12.18.0/';
  var CONFIG = {
    apiKey: 'AIzaSyBoWSJEfSn5eSVtCCcEtnqqVOU3aabsE14',
    authDomain: 'iron-log-5324e.firebaseapp.com',
    projectId: 'iron-log-5324e',
    storageBucket: 'iron-log-5324e.firebasestorage.app',
    messagingSenderId: '652877419320',
    appId: '1:652877419320:web:77dcdda6d229eadf4527cd',
  };

  var fbPromise = null;
  function fb() {
    if (!fbPromise) {
      fbPromise = Promise.all([
        import(SDK + 'firebase-app.js'),
        import(SDK + 'firebase-auth.js'),
        import(SDK + 'firebase-firestore.js'),
      ]).then(function (m) {
        var app = m[0].initializeApp(CONFIG);
        var au = m[1], fs = m[2];
        var auth = au.getAuth(app);
        var db = fs.getFirestore(app);
        // Finish a pending Google redirect first, then wait until Firebase knows who is signed in.
        var ready = au.getRedirectResult(auth).catch(function (e) { console.error('Redirect sign-in failed', e); })
          .then(function () { return auth.authStateReady(); });
        return { au: au, fs: fs, auth: auth, db: db, ready: ready };
      });
    }
    return fbPromise;
  }
  function toUser(u) { return u ? { uid: u.uid, email: u.email, displayName: u.displayName } : null; }
  function docRef(f, path) { return f.fs.doc(f.db, path); }
  function snapData(s) { return s.exists() ? s.data() : null; }

  var FirebaseAuthentication = {
    getCurrentUser: function () {
      return fb().then(function (f) { return f.ready.then(function () { return { user: toUser(f.auth.currentUser) }; }); });
    },
    signInWithGoogle: function () {
      // Leaves the page and comes back signed in; getCurrentUser picks it up after the reload.
      return fb().then(function (f) { return f.au.signInWithRedirect(f.auth, new f.au.GoogleAuthProvider()); })
        .then(function () { return { user: null }; });
    },
    signOut: function () { return fb().then(function (f) { return f.au.signOut(f.auth); }); },
    addListener: function (event, cb) {
      return fb().then(function (f) {
        return f.ready.then(function () {
          var off = f.au.onAuthStateChanged(f.auth, function (u) { cb({ user: toUser(u) }); });
          return { remove: off };
        });
      });
    },
  };

  var subs = {}, subCount = 0;
  var FirebaseFirestore = {
    getDocument: function (o) {
      return fb().then(function (f) { return f.fs.getDoc(docRef(f, o.reference)); })
        .then(function (s) { return { snapshot: { id: s.id, path: o.reference, data: snapData(s) } }; });
    },
    setDocument: function (o) { return fb().then(function (f) { return f.fs.setDoc(docRef(f, o.reference), o.data); }); },
    deleteDocument: function (o) { return fb().then(function (f) { return f.fs.deleteDoc(docRef(f, o.reference)); }); },
    addDocumentSnapshotListener: function (o, cb) {
      return fb().then(function (f) {
        var id = 'web-' + (++subCount);
        subs[id] = f.fs.onSnapshot(docRef(f, o.reference),
          function (s) { cb({ snapshot: { id: s.id, path: o.reference, data: snapData(s) } }, null); },
          function (e) { cb(null, e); });
        return id;
      });
    },
    removeSnapshotListener: function (o) {
      if (subs[o.callbackId]) { subs[o.callbackId](); delete subs[o.callbackId]; }
      return Promise.resolve();
    },
  };

  // Files written for export/share live in memory until they're shared.
  var files = {};
  var Filesystem = {
    writeFile: function (o) { files[o.path] = o.data; return Promise.resolve({ uri: 'web-file:' + o.path }); },
    getUri: function (o) { return Promise.resolve({ uri: 'web-file:' + o.path }); },
  };
  var Share = {
    share: function (o) {
      var list = (o.files || []).map(function (uri) {
        var name = String(uri).replace('web-file:', '');
        return new File([files[name] || ''], name, { type: 'application/json' });
      });
      if (list.length && navigator.canShare && navigator.canShare({ files: list })) {
        return navigator.share({ title: o.title, text: o.text, files: list }).catch(function (e) {
          if (e && e.name === 'AbortError') return;
          throw e;
        });
      }
      list.forEach(function (file) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      });
      return Promise.resolve();
    },
  };

  var App = {
    addListener: function (event, cb) {
      if (event !== 'resume') return Promise.resolve({ remove: function () {} });
      var h = function () { if (document.visibilityState === 'visible') cb({}); };
      document.addEventListener('visibilitychange', h);
      return Promise.resolve({ remove: function () { document.removeEventListener('visibilitychange', h); } });
    },
    exitApp: function () { return Promise.resolve(); },
  };

  window.Capacitor = C || {};
  window.Capacitor.Plugins = Object.assign(window.Capacitor.Plugins || {}, {
    FirebaseAuthentication: FirebaseAuthentication,
    FirebaseFirestore: FirebaseFirestore,
    Filesystem: Filesystem,
    Share: Share,
    App: App,
  });
  window.__compoundWeb = true;
})();
