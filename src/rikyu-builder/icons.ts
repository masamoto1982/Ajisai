// The icons Rikyu Builder draws, as strokes in the text colour on a 24 × 24
// grid (SVG markup inside an <svg>), shared by the workspace, its menus and
// the panel, so one thing is drawn one way everywhere.

import { SVG_NS } from './dom';

export const ICONS = {
    add: '<path d="M12 5v14M5 12h14"/>',
    language: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    previous: '<path d="M15 5l-7 7 7 7"/>',
    next: '<path d="M9 5l7 7-7 7"/>',
    flip: '<path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3"/><path d="M18 3v4h-4M6 21v-4h4"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
    list: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    left: '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>',
    center: '<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>',
    right: '<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>',
    top: '<path d="M4 4h16M12 20V9M8 13l4-4 4 4"/>',
    middle: '<path d="M4 12h16M12 3v5M9 6l3 2 3-2M12 21v-5M9 18l3-2 3 2"/>',
    bottom: '<path d="M4 20h16M12 4v11M8 11l4 4 4-4"/>',
    // The style tools draw their icon in the top part, over a bar showing the value.
    fill: '<path d="M5 11l6-6 7 7-6 6z"/><path d="M19 13c1 1.5 1.5 2.3 1.5 3a1.5 1.5 0 0 1-3 0c0-.7.5-1.5 1.5-3z"/>',
    line: '<path d="M4 17L17 4l3 3L7 20H4z"/>',
    lineWidth: '<path d="M4 5h16" stroke-width="1"/><path d="M4 10h16" stroke-width="2.2"/><path d="M4 16h16" stroke-width="3.6"/>',
    lineStyle: '<path d="M4 6h16"/><path d="M4 12h4M11 12h4M18 12h2"/><path d="M4 18h1M8 18h1M12 18h1M16 18h1M20 18h0"/>',
    textColor: '<path d="M6 18L12 4l6 14M8.5 13h7"/>',
    textSize: '<path d="M3 19l5-12 5 12M4.7 15h6.6"/><path d="M14 19l3.5-8 3.5 8M15.2 16.5h4.6"/>',
    drawLine: '<path d="M4 20c3-8 6-2 9-9s5-5 7-7"/>',
    // A sheet's back: its page standing wide or high, and what is done to it.
    landscape: '<rect x="3" y="6.5" width="18" height="11" rx="1"/>',
    portrait: '<rect x="6.5" y="3" width="11" height="18" rx="1"/>',
    trash: '<path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
    expand: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
    chart: '<path d="M4 20h16M4 4v16"/><path d="M8 16v-5M12 16V7M16 16v-8"/>',
    print: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="1"/><path d="M7 14h10v7H7z"/>',
    save: '<path d="M12 4v11M7 10l5 5 5-5M4 20h16"/>',
    open: '<path d="M3 6h6l2 2h10v11H3z"/>',
    // Edit, arrange and style, as the panel's Tools lay them out.
    cut: '<path d="M6 6l12 12M18 6L6 18M8.5 18.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM20.5 18.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z"/>',
    copy: '<path d="M9 9h11v11H9zM5 15H4V4h11v1"/>',
    paste: '<path d="M8 4h8v3H8zM6 5H5v16h14V5h-1M9 12h6M9 16h6"/>',
    duplicate: '<path d="M8 8h12v12H8zM4 4h12v2M4 4v12h2M14 11v6M11 14h6"/>',
    alignLeft: '<path d="M4 3v18M8 6h10v4H8zM8 14h6v4H8z"/>',
    alignCentre: '<path d="M12 3v18M6 6h12v4H6zM8 14h8v4H8z"/>',
    alignRight: '<path d="M20 3v18M6 6h10v4H6zM10 14h6v4h-6z"/>',
    alignTop: '<path d="M3 4h18M6 8h4v10H6zM14 8h4v6h-4z"/>',
    alignMiddle: '<path d="M3 12h18M6 6h4v12H6zM14 8h4v8h-4z"/>',
    alignBottom: '<path d="M3 20h18M6 6h4v10H6zM14 10h4v6h-4z"/>',
    across: '<path d="M3 4v16M21 4v16M8 8h3v8H8zM13 8h3v8h-3z"/>',
    down: '<path d="M4 3h16M4 21h16M8 8h8v3H8zM8 13h8v3H8z"/>',
    front: '<path d="M4 4h11v11H4zM9 9h11v11H9z"/>',
    forward: '<path d="M4 4h11v11H4zM9 9h11v11H9zM12 15l2.5-2.5L17 15"/>',
    backward: '<path d="M9 9h11v11H9zM4 4h11v11H4zM7 7l2.5 2.5L12 7"/>',
    back: '<path d="M9 9h11v11H9zM4 4h11v11H4z"/>',
    font: '<path d="M5 20h5M7.5 20V4H4v2M7.5 4H11v2M14 20h6M17 20v-9h-3M17 11h3"/>',
    textPosition: '<path d="M4 4h16v16H4zM9 12h6"/>',
    outline: '<path d="M12 3l8 6-3 11H7L4 9z"/>',
    corners: '<path d="M4 20V10a6 6 0 0 1 6-6h10"/>',
    kind: '<path d="M4 5h16v14H4zM8 10l2 2 4-4"/>',
    names: '<path d="M4 8h8M4 12h12M4 16h6"/>',
    grid: '<path d="M4 4h16v16H4zM4 12h16M12 4v16"/>',
    ops: '<path d="M8 5v14l11-7z"/>',
    // The panel's own: rename a project, and close or open the panel.
    rename: '<path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/>',
    closePanel: '<path d="M4 4h16v16H4zM9 4v16M16 9l-3 3 3 3"/>',
    openPanel: '<path d="M4 4h16v16H4zM9 4v16M13 9l3 3-3 3"/>',

} as const;

export type IconName = keyof typeof ICONS;

/** An icon of `paths` (ICONS' markup), `size` pixels square unless the stylesheet sizes it. */
export const strokeIcon = (paths: string, size = 16, width = 1.8): SVGSVGElement => {
    const svg = document.createElementNS(SVG_NS, 'svg');
    for (const [name, value] of [['width', String(size)], ['height', String(size)], ['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', String(width)], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true']] as const) {
        svg.setAttribute(name, value);
    }
    svg.innerHTML = paths;
    return svg;
};
