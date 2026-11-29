// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyBoWSJEfSn5eSVtCCcEtnqqVOU3aabsE14",
  authDomain: "iron-log-5324e.firebaseapp.com",
  projectId: "iron-log-5324e",
  storageBucket: "iron-log-5324e.firebasestorage.app",
  messagingSenderId: "652877419320",
  appId: "1:652877419320:web:77dcdda6d229eadf4527cd",
  measurementId: "G-0W3QX1N6SZ"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);