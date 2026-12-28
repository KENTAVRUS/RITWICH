const paths = {
  settings: "M19.78 10.63 L21.93 10.78 L21.93 13.22 L19.78 13.37 L19.02 14.91 L18.47 16.53 L19.88 18.16 L18.16 19.88 L16.53 18.47 L14.91 19.02 L13.37 19.78 L13.22 21.93 L10.78 21.93 L10.63 19.78 L9.09 19.02 L7.47 18.47 L5.84 19.88 L4.12 18.16 L5.53 16.53 L4.98 14.91 L4.22 13.37 L2.07 13.22 L2.07 10.78 L4.22 10.63 L4.98 9.09 L5.53 7.47 L4.12 5.84 L5.84 4.12 L7.47 5.53 L9.09 4.98 L10.63 4.22 L10.78 2.07 L13.22 2.07 L13.37 4.22 L14.91 4.98 L16.53 5.53 L18.16 4.12 L19.88 5.84 L18.47 7.47 L19.02 9.09Z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0",
  refresh: "M20 5v6h-6 M20 11a8 8 0 1 0-1.6 6",
  warm: "M14 2 4 14h7l-1 8 10-12h-7z",
  auto: "m16 2 4 4-4 4 M20 6H8a5 5 0 0 0-5 5 M8 22l-4-4 4-4 M4 18h12a5 5 0 0 0 5-5",
  timer: "M9 2h6 M12 6a8 8 0 1 0 .01 0 M12 10v4l3 2 M18 7l2-2",
  add: "M10 4a4 4 0 1 0 .01 0 M3 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2 M20 7v6 M17 10h6",
  close: "M5 5l14 14M19 5 5 19",
  check: "m4 12 5 5L20 6",
  swap: "M3 7h17l-4-4 M21 17H4l4 4",
  sun: "M12 7a5 5 0 1 0 .01 0 M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4",
  moon: "M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 11Z",
};

export function Glyph({ name }: { name: keyof typeof paths }) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}
