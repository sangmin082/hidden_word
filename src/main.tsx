import { SystemBars, SystemBarsStyle } from "@capacitor/core";
import { createRoot } from "react-dom/client";
import App from "./App";
import { startMonetization } from "./monetize";
import "./styles.css";

// 바탕이 짙은 보라라 상태 표시줄 글자를 밝게 한다 (웹에서는 아무 일도 하지 않는다)
SystemBars.setStyle({ style: SystemBarsStyle.Dark }).catch(() => {});
startMonetization();

createRoot(document.getElementById("root")!).render(<App />);
