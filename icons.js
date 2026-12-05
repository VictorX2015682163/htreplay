const paths={
 map:'<path d="m3 5 6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15m6-12v15"/>',
 knife:'<path d="m3 19 5-5 3 3-5 5zM8 13l3 4M10 14C12 10 17 4 22 2c-1 6-4 11-9 14z"/>',
 help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.7 2.7 0 0 1 5.3.5c0 2-2.8 2.3-2.8 4.4m0 3h.01"/>',
 maximize:'<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
 radio:'<circle cx="12" cy="12" r="1.7"/><path d="M7.7 7.5a6 6 0 0 0 0 9m8.6-9a6 6 0 0 1 0 9M4.4 4.5a10.3 10.3 0 0 0 0 15m15.2-15a10.3 10.3 0 0 1 0 15"/>',
 layers:'<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
 chevronDown:'<path d="m6 9 6 6 6-6"/>',chevronLeft:'<path d="m15 6-6 6 6 6"/>',chevronRight:'<path d="m9 6 6 6-6 6"/>',
 crosshair:'<circle cx="12" cy="12" r="6"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/>',
 target:'<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/><circle cx="12" cy="12" r="2.7"/>',
 plus:'<path d="M12 4v16M4 12h16"/>',minus:'<path d="M4 12h16"/>',
 mouse:'<rect x="6" y="2.5" width="12" height="19" rx="6"/><path d="M12 6v4"/>',
 arrowUpRight:'<path d="M6 18 18 6M7 6h11v11"/>',longArrow:'<path d="M2 12h18m-6-6 6 6-6 6"/>',
 keyboard:'<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M5 9h1m3 0h1m3 0h1m3 0h1M5 12h1m3 0h1m3 0h1m3 0h1m-10 3h8"/>',
 play:'<path d="m6 3 14 9-14 9z" fill="currentColor" stroke="none"/>',x:'<path d="m5 5 14 14M19 5 5 19"/>',
 spawn:'<path d="m12 3 8 16-8-4-8 4z" fill="currentColor" stroke="none"/>',
 zip:'<path d="m4 15 16-8M5 18l15-7M10 11l1-5 3-1 2 3"/>',ladder:'<path d="M6 2v20m12-20v20M6 5h12M6 10h12M6 15h12M6 20h12"/>'
};
export function glyph(n){return '<svg viewBox="0 0 24 24" aria-hidden="true">'+(paths[n]??'')+'</svg>'}
export function icons(el=document){el.querySelectorAll('i[data-icon]').forEach(i=>{i.innerHTML=glyph(i.dataset.icon)})}
