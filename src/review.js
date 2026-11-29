export const kinds = [
  "Nota",
  "Seta",
  "Retângulo",
  "Destaque",
  "Nuvem",
  "Caneta",
];
export const statuses = ["Aberto", "Respondido", "Verificado"];
const legacyMagic = "REVISA01";
const magic = "REVISA02";
const headerSize = 12;
const encode = new TextEncoder();
const decode = new TextDecoder("utf-8", { fatal: true });

export function createReview(name) {
  return {
    name,
    lastFindingId: 0,
    lastMarkId: 0,
    findings: [],
    marks: [],
  };
}

const positiveInteger = (value) => Number.isSafeInteger(value) && value > 0;
const validCounter = (value) => Number.isSafeInteger(value) && value >= 0;

function validateReview(review) {
  if (
    typeof review?.name !== "string" ||
    !Array.isArray(review.findings) ||
    !Array.isArray(review.marks)
  )
    throw Error("Documento de revisão inválido.");
  if (!validCounter(review.lastFindingId) || !validCounter(review.lastMarkId))
    throw Error("Numeração da revisão inválida.");

  const findingIds = new Set();
  for (const finding of review.findings) {
    if (
      !positiveInteger(finding?.id) ||
      finding.id > review.lastFindingId ||
      findingIds.has(finding.id)
    )
      throw Error("Número de apontamento inválido ou repetido na revisão.");
    if (
      !positiveInteger(finding.page) ||
      !statuses.includes(finding.status) ||
      !["author", "comment", "reply"].every(
        (key) => typeof finding[key] === "string",
      )
    )
      throw Error("Dados inválidos no apontamento " + ref(finding.id) + ".");
    findingIds.add(finding.id);
  }

  const markIds = new Set();
  for (const mark of review.marks) {
    if (
      !positiveInteger(mark?.id) ||
      mark.id > review.lastMarkId ||
      markIds.has(mark.id)
    )
      throw Error("Identificador de marca inválido ou repetido na revisão.");
    if (
      !positiveInteger(mark.page) ||
      !kinds.includes(mark.kind) ||
      !Array.isArray(mark.points) ||
      mark.points.length < 1 ||
      !mark.points.every(
        (point) =>
          Array.isArray(point) &&
          point.length === 2 &&
          point.every(
            (coord) => Number.isFinite(coord) && coord >= 0 && coord <= 1,
          ),
      )
    )
      throw Error(
        "Página, ferramenta ou coordenadas inválidas na marca " + mark.id + ".",
      );
    if (mark.findingId !== null && !findingIds.has(mark.findingId))
      throw Error(
        "A marca " + mark.id + " faz referência a um apontamento inexistente.",
      );
    markIds.add(mark.id);
  }
}

function migrateLegacy(legacy) {
  if (!Array.isArray(legacy?.items))
    throw Error("Documento de revisão inválido.");
  const review = createReview(legacy.name);
  for (const item of legacy.items) {
    if (!positiveInteger(item?.id))
      throw Error("Número de apontamento inválido na revisão.");
    const { id, page, author, comment, reply, status, kind, points } = item;
    review.findings.push({ id, page, author, comment, reply, status });
    review.marks.push({ id, page, kind, points, findingId: id });
    review.lastFindingId = Math.max(review.lastFindingId, id);
  }
  review.lastMarkId = review.lastFindingId;
  return review;
}

export function pack(pdf, review) {
  validateReview(review);
  const meta = encode.encode(JSON.stringify(review));
  const header = new Uint8Array(headerSize);
  header.set(encode.encode(magic));
  new DataView(header.buffer).setUint32(magic.length, meta.length);
  return new Blob([header, meta, pdf], {
    type: "application/octet-stream",
  });
}

export function unpack(bytes) {
  if (bytes.length < headerSize) throw Error("Revisão incompleta.");
  const version = String.fromCharCode(...bytes.subarray(0, magic.length));
  if (version !== magic && version !== legacyMagic)
    throw Error("Versão de arquivo .revisa desconhecida.");
  const header = new DataView(bytes.buffer, bytes.byteOffset, headerSize);
  const end = headerSize + header.getUint32(magic.length);
  if (end >= bytes.length) throw Error("Revisão incompleta.");
  let metadata;
  try {
    metadata = JSON.parse(decode.decode(bytes.subarray(headerSize, end)));
  } catch {
    throw Error("Metadados da revisão inválidos.");
  }
  const review = version === legacyMagic ? migrateLegacy(metadata) : metadata;
  validateReview(review);
  return { review, pdf: bytes.slice(end) };
}
export function ref(id) {
  return "R-" + String(id).padStart(2, "0");
}

// All positions are fractions of the displayed, rotated crop box.
export function paint(ctx, mark, width, height) {
  const points = mark.points.map(([x, y]) => [x * width, y * height]);
  const [x, y] = points[0],
    [ex, ey] = points.at(-1);
  const unit = Math.max(0.65, Math.min(width, height) / 680);
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = "#c53418";
  ctx.lineWidth = 2.1 * unit;
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.beginPath();
  switch (mark.kind) {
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
  if (mark.findingId !== null || mark.kind === "Nota") {
    ctx.font = "bold " + 11 * unit + "px sans-serif";
    const label = mark.findingId === null ? "Nota" : ref(mark.findingId);
    const w = ctx.measureText(label).width + 8 * unit;
    const lx = Math.max(0, Math.min(x, width - w)),
      ly = Math.max(0, Math.min(y - 17 * unit, height - 17 * unit));
    ctx.fillStyle = "#a72e1b";
    ctx.fillRect(lx, ly, w, 17 * unit);
    ctx.fillStyle = "white";
    ctx.fillText(label, lx + 4 * unit, ly + 12 * unit);
  }
  ctx.restore();
}
