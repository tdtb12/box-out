import { mount } from "svelte";
// Self-hosted, so the CSP's default-src 'self' covers them: no font CDN.
import "@fontsource/syne/700.css";
import "@fontsource/syne/800.css";
import "@fontsource/plus-jakarta-sans/400.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import App from "./ui/App.svelte";
import "./ui/styles.css";

mount(App, { target: document.getElementById("app")! });
