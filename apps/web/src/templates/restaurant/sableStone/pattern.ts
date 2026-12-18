/**
 * Original "supper club" line-icon tile: plate with cutlery, wine glass, herb sprig, flame,
 * bread loaf and a ✳ mark. It is used only as a CSS mask (see `.ss-patterned::before`), so the
 * stroke colour here is irrelevant: the visible colour is `currentColor` at low opacity.
 */
const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
<g transform="translate(44 42)"><circle r="15"/><circle r="9"/><path d="M-26 -15v9a3 3 0 0 0 6 0v-9M-23 -15v28M26 -15c-5 4-5 13 0 15v13"/></g>
<g transform="translate(160 40)"><path d="M-9 -16h18c0 12-4 18-9 18s-9-6-9-18zM0 2v13M-7 15h14M-7 -8h14"/></g>
<g transform="translate(104 122) rotate(-20)"><path d="M0 19V-19M0 9c-8-2-12-8-12-14 6 0 11 5 12 10M0 -1c8-2 12-8 12-14-6 0-11 5-12 10M0 -11c-5-2-7-6-7-9 4 0 7 3 7 6"/></g>
<g transform="translate(206 128)"><path d="M0 18c-9 0-14-6-14-13 0-8 7-11 7-19 5 3 7 7 7 11 2-3 3-5 3-8 6 5 11 10 11 16 0 7-5 13-14 13zM0 18c-4 0-6-3-6-6 0-4 4-6 4-9 4 3 8 6 8 10 0 3-2 5-6 5"/></g>
<g transform="translate(46 196)"><path d="M-20 8v-6c0-9 9-14 20-14s20 5 20 14v6c0 2-1 3-3 3h-34c-2 0-3-1-3-3zM-9 -6l-3 6M1 -8l-3 6M11 -6l-3 6"/></g>
<g transform="translate(160 198)"><path d="M0 -12v24M-12 0h24M-8.5 -8.5l17 17M8.5 -8.5l-17 17"/></g>
<path d="M92 34c4-4 8 4 12 0s8 4 12 0M10 112c4-4 8 4 12 0M214 222c4-4 8 4 12 0"/>
<circle cx="112" cy="196" r="1.8" fill="#000" stroke="none"/><circle cx="214" cy="56" r="1.8" fill="#000" stroke="none"/><circle cx="34" cy="120" r="1.8" fill="#000" stroke="none"/>
</svg>`;

export const supperClubPatternUrl = `url("data:image/svg+xml,${encodeURIComponent(tile.replace(/\n/gu, ""))}")`;
