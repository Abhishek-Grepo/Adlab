import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";

const firebaseConfig = {
  apiKey: "AIzaSyAmyaL-adXx1CZuoFtggiiARK_BgM0Ixlc",
  authDomain: "adlab-d6ed9.firebaseapp.com",
  projectId: "adlab-d6ed9",
  storageBucket: "adlab-d6ed9.firebasestorage.app",
  messagingSenderId: "525758699023",
  appId: "1:525758699023:web:c105bf916e4fb54cc0757a",
  measurementId: "G-PMCRP0RZTR",
};

export const app = initializeApp(firebaseConfig);
export const analytics = getAnalytics(app);
