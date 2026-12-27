const paths = {
  brand: "M18 15v-2a3 3 0 0 0-3-3H6l-4 4V5a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v1 M7 14v2a3 3 0 0 0 3 3h8l4 3V11a3 3 0 0 0-3-3",
  plus: "M12 5v14M5 12h14",
  history: "M3 10a9 9 0 1 1 2 8M3 4v6h6M12 7v5l4 2",
  person: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0",
  swap: "M4 7h16l-4-4M20 17H4l4 4",
  tool: "M14 4a6 6 0 0 0-3 7l-8 8 2 2 8-8a6 6 0 0 0 7-8l-4 4-3-3 3-3Z",
  sliders: "M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM17 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3m0 3h.01",
  shield: "M12 2 4 5v6c0 5 3 8 8 11 5-3 8-6 8-11V5ZM8.5 12l2.5 2.5 4.5-5",
  request: "M6 18H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-5 4ZM8 9h8m-8 4h5",
  chat: "M5 15H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v2M2 17l3-2M10 9h10a2 2 0 0 1 2 2v10l-4-3h-8a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2Z",
  codex: "M12 2 3 7v10l9 5 9-5V7ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5v5",
  claude: "M12 2v20M2 12h20M5 5l14 14M5 19 19 5M8 3l8 18M3 16l18-8M3 8l18 8M8 21l8-18",
  file: "M14 2H5v20h14V7ZM14 2v6h5M8 12h8m-8 4h8",
  play: "M7 4v16l13-8Z",
  pause: "M8 5v14m8-14v14",
  stop: "M5 5h14v14H5Z",
  check: "M4 12l5 5L20 6",
  close: "M6 6l12 12M6 18 18 6",
  retry: "M3 10a9 9 0 1 1 2 8M3 4v6h6",
  lock: "M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3M12 14v3",
  alert: "M12 3 2 21h20ZM12 10v4m0 3h.01",
};

export function Icon({ name, size = 17 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth={name === "pause" ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}

export function ConversationArt() {
  return <svg aria-hidden="true" width="142" height="106" viewBox="0 0 142 106" fill="none">
    <circle cx="71" cy="53" r="52" fill="#f0f6ff"/>
    <path d="M7 50h10m-5-5v10M120 19h8m-4-4v8" stroke="#94b4e6" strokeWidth="2.5" strokeLinecap="round"/>
    <path d="M36 24h43a9 9 0 0 1 9 9v23a9 9 0 0 1-9 9H48L33 76V65a9 9 0 0 1-6-9V33a9 9 0 0 1 9-9Z" fill="white" stroke="#638ed1" strokeWidth="2.5" strokeLinejoin="round"/>
    {[43,55,67].map(cx => <circle key={cx} cx={cx} cy="43" r="3" fill="#638ed1"/>)}
    <path d="M76 48h30a9 9 0 0 1 9 9v31l-12-8H76a9 9 0 0 1-9-9V57a9 9 0 0 1 9-9Z" fill="#087566" stroke="#087566" strokeWidth="2.5" strokeLinejoin="round"/>
    <path d="m84 64 5 5 10-11" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}
