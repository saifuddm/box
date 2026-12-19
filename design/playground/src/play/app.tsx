import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { MotionConfig } from "motion/react";
import { StoreProvider, generateName, useRoute, useStore } from "./store";
import { UIProvider, useUI } from "./ui";
import { Home, NotFound, OpenScreen, TextPage } from "./screens";
import { BoxRoute } from "./box";
import "../styles.css";
import "../playful/playful.css";
import "./play.css";

function NewBox() {
  const store = useStore();
  const ui = useUI();
  useEffect(() => {
    const name = generateName();
    store.createBox(name);
    location.replace(`#/b/${name}`);
    ui.toast(`Created ${name}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function Router() {
  const route = useRoute();
  const store = useStore();
  useEffect(() => { parent.postMessage({ type: "route", route }, "*"); }, [route]);
  const [path, query = ""] = route.split("?");
  if (path === "/") return <Home />;
  if (path === "/new") return <NewBox />;
  if (path === "/open") return <OpenScreen key={query} scan={query.includes("scan")} />;
  if (path === "/about") return <TextPage kind="about" />;
  if (path === "/why") return <TextPage kind="why" />;
  const m = path.match(/^\/b\/([^/]+)$/);
  if (m && store.data.boxes[m[1]]) return <BoxRoute key={m[1]} name={m[1]} />;
  return <NotFound what={m ? m[1] : path.slice(1) || "that"} />;
}

createRoot(document.getElementById("root")!).render(
  <MotionConfig reducedMotion="user">
    <StoreProvider><UIProvider><Router /></UIProvider></StoreProvider>
  </MotionConfig>,
);
