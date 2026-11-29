export const kinds = [
  "Nota",
  "Seta",
  "Retângulo",
  "Destaque",
  "Nuvem",
  "Caneta",
];
export const statuses = ["Aberto", "Respondido", "Verificado"];
const magic = "REVISA01";
const encode = new TextEncoder();
const decode = new TextDecoder();

export function pack(pdf, review) {
  const meta = encode.encode(JSON.stringify(review));
  const header = new Uint8Array(12);
  header.set(encode.encode(magic));
  new DataView(header.buffer).setUint32(8, meta.length);
  return new Blob([header, meta, pdf], { type: "application/octet-stream" });
}

export function unpack(bytes) {
  if (bytes.length < 13 || decode.decode(bytes.subarray(0, 8)) !== magic)
    throw Error("Formato de revisão desconhecido.");
  const end = 12 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(8);
  if (end >= bytes.length) throw Error("Revisão incompleta.");
  const review = JSON.parse(decode.decode(bytes.subarray(12, end)));
  if (typeof review.name !== "string" || !Array.isArray(review.items))
    throw Error("Documento de revisão inválido.");
  const ids = new Set();
  for (const item of review.items) {
    if (
      !Number.isSafeInteger(item.id) ||
      item.id < 1 ||
      ids.has(item.id) ||
      !Number.isSafeInteger(item.page) ||
      item.page < 1 ||
      !statuses.includes(item.status) ||
      !kinds.includes(item.kind) ||
      !["author", "comment", "reply"].every(
        (k) => typeof item[k] === "string",
      ) ||
      !Array.isArray(item.points) ||
      item.points.length < 1 ||
      !item.points.every(
        (p) =>
          Array.isArray(p) &&
          p.length === 2 &&
          p.every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
      )
    )
      throw Error("Marcação inválida na revisão.");
    ids.add(item.id);
  }
  return { review, pdf: bytes.slice(end) };
}
export function ref(id) {
  return "R-" + String(id).padStart(2, "0");
}

// All positions are fractions of the displayed, rotated crop box.
export function paint(ctx, item, width, height) {
  const points = item.points.map(([x, y]) => [x * width, y * height]);
  const [x, y] = points[0],
    [ex, ey] = points.at(-1);
  const unit = Math.max(0.65, Math.min(width, height) / 680);
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = "#c53418";
  ctx.lineWidth = 2.1 * unit;
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.beginPath();
  switch (item.kind) {
    case "Destaque":
      ctx.fillStyle = "rgba(255,192,0,.32)";
      ctx.fillRect(x, y, ex - x, ey - y);
      break;
    case "Retângulo":
      ctx.strokeRect(x, y, ex - x, ey - y);
      break;
    case "Nuvem": {
      const left = Math.min(x, ex),
        top = Math.min(y, ey);
      const w = Math.abs(x - ex),
        h = Math.abs(y - ey);
      ctx.moveTo(left, top);
      for (const [sx, sy, dx, dy] of [
        [left, top, w, 0],
        [left + w, top, 0, h],
        [left + w, top + h, -w, 0],
        [left, top + h, 0, -h],
      ]) {
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (15 * unit)));
        for (let i = 0; i < steps; i++) {
          const mid = (i + 0.5) / steps;
          ctx.quadraticCurveTo(
            sx + dx * mid + (dy / steps) * 0.4,
            sy + dy * mid - (dx / steps) * 0.4,
            sx + (dx * (i + 1)) / steps,
            sy + (dy * (i + 1)) / steps,
          );
        }
      }
      ctx.stroke();
      break;
    }
    case "Seta": {
      const angle = Math.atan2(ey - y, ex - x);
      ctx.moveTo(x, y);
      ctx.lineTo(ex, ey);
      for (const offset of [-0.48, 0.48]) {
        ctx.moveTo(ex, ey);
        ctx.lineTo(
          ex - 12 * unit * Math.cos(angle + offset),
          ey - 12 * unit * Math.sin(angle + offset),
        );
      }
      ctx.stroke();
      break;
    }
    case "Caneta":
      ctx.moveTo(x, y);
      points.forEach(([px, py]) => ctx.lineTo(px, py));
      ctx.stroke();
      break;
  }
  ctx.font = "bold " + 11 * unit + "px sans-serif";
  const label = ref(item.id),
    w = ctx.measureText(label).width + 8 * unit;
  const lx = Math.max(0, Math.min(x, width - w)),
    ly = Math.max(0, Math.min(y - 17 * unit, height - 17 * unit));
  ctx.fillStyle = "#a72e1b";
  ctx.fillRect(lx, ly, w, 17 * unit);
  ctx.fillStyle = "white";
  ctx.fillText(label, lx + 4 * unit, ly + 12 * unit);
  ctx.restore();
}
