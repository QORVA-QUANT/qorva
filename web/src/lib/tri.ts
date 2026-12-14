// The triangle lattice behind every halftone picture on the site (hero painting, the risk scene).
// Rows of equilateral triangles that alternate point-up and point-down; each one is drawn at its
// own size around its centroid, so a picture is just a size (and colour) per cell.

export type TriCell = { x: number; y: number; up: boolean };

/** Cells covering a W×H box (and a little past its edges), side `side`. */
export function lattice(W: number, H: number, side: number): TriCell[] {
  const h = side * 0.866;
  const rows = Math.ceil(H / h) + 1;
  const cols = Math.ceil(W / (side / 2)) + 2;
  const cells: TriCell[] = [];
  for (let r = 0; r < rows; r++) {
    for (let i = -1; i < cols; i++) {
      const up = (i + r) % 2 === 0;
      cells.push({ x: (i * side) / 2, y: r * h + (up ? (2 * h) / 3 : h / 3), up });
    }
  }
  return cells;
}

/** Adds one triangle of side `a` centred on (x, y) to `path`. */
export function addTri(path: Path2D, x: number, y: number, up: boolean, a: number) {
  const hh = a * 0.866;
  if (up) {
    path.moveTo(x, y - (2 * hh) / 3);
    path.lineTo(x + a / 2, y + hh / 3);
    path.lineTo(x - a / 2, y + hh / 3);
  } else {
    path.moveTo(x, y + (2 * hh) / 3);
    path.lineTo(x - a / 2, y - hh / 3);
    path.lineTo(x + a / 2, y - hh / 3);
  }
  path.closePath();
}

/** Sizes the canvas to its CSS box at up to `maxDpr`× pixel density; returns the CSS size. */
export function fitCanvas(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, maxDpr = 2) {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { W: r.width, H: r.height, rect: r };
}
