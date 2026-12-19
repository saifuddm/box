import lottie from "lottie-web/build/player/lottie_light";
const files = import.meta.glob("./lottie/*-light.json", { eager: true, import: "default" }) as Record<string, any>;
const q = new URLSearchParams(location.search);
const only = q.get("only"), from = Number(q.get("from") ?? 0), to = q.get("to");
const root = document.getElementById("s")!;
for (const [path, data] of Object.entries(files)) {
  if (only && !path.includes(only)) continue;
  const row = document.createElement("div");
  row.style.cssText = "display:flex;gap:4px;align-items:center;padding:4px";
  row.innerHTML = `<b style="width:70px">${path.split("/").pop()!.replace("-light.json", "")}</b>`;
  root.appendChild(row);
  const op = data.op;
  for (let k = 0; k < 8; k++) {
    const end = to ? Number(to) : op - 1;
    const f = Math.round(from + (end - from) * k / 7);
    const c = document.createElement("div");
    c.style.cssText = "width:110px;height:110px;border:1px solid #eee;position:relative";
    c.innerHTML = `<span style="position:absolute;left:2px;top:0;color:#999">${f}</span>`;
    row.appendChild(c);
    const an = lottie.loadAnimation({ container: c, renderer: "svg", loop: false, autoplay: false, animationData: data });
    an.addEventListener("DOMLoaded", () => an.goToAndStop(f, true));
  }
}
