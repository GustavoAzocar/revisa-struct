export const kinds = [
  "Nota",
  "Seta",
  "Chamada",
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
export const calloutTextLimit = 250;

export function defaultStyle(kind) {
  const color =
    kind === "Destaque" ? "#ffc000" : kind === "Nota" ? "#a72e1b" : "#c53418";
  return { color, width: 2.1, opacity: kind === "Destaque" ? 0.32 : 1 };
}

export function validStyle(style) {
  return (
    typeof style?.color === "string" &&
    /^#[0-9a-f]{6}$/i.test(style.color) &&
    Number.isFinite(style.width) &&
    style.width >= 0.5 &&
    style.width <= 12 &&
    Number.isFinite(style.opacity) &&
    style.opacity >= 0.05 &&
    style.opacity <= 1
  );
}

export function validCalloutBox(points) {
  return (
    points.length === 3 &&
    points[2][0] > points[1][0] &&
    points[2][1] > points[1][1]
  );
}

export function appendMarks(
  review,
  page,
  marks,
  target,
  { author = "", comment = "" } = {},
) {
  if (!marks.length)
    throw Error("O lançamento precisa de pelo menos uma marca.");
  const newFinding = target === "new";
  const findingId = newFinding ? review.lastFindingId + 1 : target;
  const lastMarkId = review.lastMarkId + marks.length;
  if (
    !Number.isSafeInteger(lastMarkId) ||
    (findingId !== null && !positiveInteger(findingId))
  )
    throw Error(
      "A revisão atingiu o limite de numeração de marcas ou apontamentos.",
    );
  let finding = null;
  if (newFinding) {
    finding = {
      id: findingId,
      page,
      author,
      comment,
      reply: "",
      status: "Aberto",
    };
  } else if (findingId !== null) {
    finding = review.findings.find((item) => item.id === findingId);
    if (!finding)
      throw Error("Selecione um apontamento para vincular as marcas.");
  }
  const created = marks.map((mark, index) => ({
    ...mark,
    id: review.lastMarkId + index + 1,
    page,
    findingId,
  }));
  if (newFinding) {
    review.findings.push(finding);
    review.lastFindingId = findingId;
  }
  review.marks.push(...created);
  review.lastMarkId = lastMarkId;
  return finding;
}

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
    if (mark.style !== undefined && !validStyle(mark.style))
      throw Error("Aparência inválida na marca " + mark.id + ".");
    if (
      mark.kind === "Chamada" &&
      (!validCalloutBox(mark.points) ||
        typeof mark.text !== "string" ||
        mark.text.length > calloutTextLimit)
    )
      throw Error("Caixa ou texto inválido na chamada " + mark.id + ".");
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

function arrow(ctx, x, y, ex, ey, unit) {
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
}

function paintCallout(ctx, points, text, unit) {
  const [[x, y], [left, top], [right, bottom]] = points;
  const nearX = Math.max(left, Math.min(right, x));
  const nearY = Math.max(top, Math.min(bottom, y));
  if (nearX !== x || nearY !== y) arrow(ctx, nearX, nearY, x, y, unit);
  const width = right - left,
    height = bottom - top;
  const padding = Math.min(6 * unit, width / 8, height / 8);
  const availableWidth = width - 2 * padding;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#fffdf8";
  ctx.fillRect(left, top, width, height);
  ctx.restore();
  ctx.strokeRect(left, top, width, height);
  ctx.save();
  ctx.font = 12 * unit + "px sans-serif";
  const lines = text.split(/\r?\n/).flatMap((paragraph) => {
    const rows = [""];
    for (const word of paragraph.trim().split(/\s+/)) {
      const row = rows.at(-1);
      const candidate = row ? row + " " + word : word;
      if (row && ctx.measureText(candidate).width > availableWidth)
        rows.push(word);
      else rows[rows.length - 1] = candidate;
    }
    return rows;
  });
  const size = Math.min(
    12 * unit,
    (height - 2 * padding) / (lines.length * 1.2),
  );
  ctx.font = size + "px sans-serif";
  ctx.fillStyle = "#28251f";
  ctx.textBaseline = "top";
  ctx.globalAlpha = 1;
  lines.forEach((line, index) =>
    ctx.fillText(
      line,
      left + padding,
      top + padding + index * size * 1.2,
      availableWidth,
    ),
  );
  ctx.restore();
}

// All positions are fractions of the displayed, rotated crop box.
export function paint(ctx, mark, width, height) {
  const points = mark.points.map(([x, y]) => [x * width, y * height]);
  const [x, y] = points[0],
    [ex, ey] = points.at(-1);
  const unit = Math.max(0.65, Math.min(width, height) / 680);
  const style = mark.style ?? defaultStyle(mark.kind);
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = style.color;
  ctx.globalAlpha = style.opacity;
  ctx.lineWidth = style.width * unit;
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.beginPath();
  switch (mark.kind) {
    case "Destaque":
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
    case "Seta":
      arrow(ctx, x, y, ex, ey, unit);
      break;
    case "Chamada":
      paintCallout(ctx, points, mark.text, unit);
      break;
    case "Caneta":
      ctx.moveTo(x, y);
      points.forEach(([px, py]) => ctx.lineTo(px, py));
      ctx.stroke();
      break;
  }
  if (mark.findingId !== null || mark.kind === "Nota") {
    const badgeOpacity = mark.kind === "Nota" ? style.opacity : 1;
    const badgeColor = mark.kind === "Nota" ? style.color : "#a72e1b";
    ctx.globalAlpha = badgeOpacity;
    ctx.font = "bold " + 11 * unit + "px sans-serif";
    const label = mark.findingId === null ? "Nota" : ref(mark.findingId);
    const w = ctx.measureText(label).width + 8 * unit;
    const lx = Math.max(0, Math.min(x, width - w)),
      ly = Math.max(0, Math.min(y - 17 * unit, height - 17 * unit));
    ctx.fillStyle = badgeColor;
    ctx.fillRect(lx, ly, w, 17 * unit);
    ctx.globalAlpha = 1;
    const bg = parseInt(badgeColor.slice(1), 16);
    const luminance =
      0.299 * (bg >> 16) + 0.587 * ((bg >> 8) & 255) + 0.114 * (bg & 255);
    ctx.fillStyle =
      luminance * badgeOpacity + 255 * (1 - badgeOpacity) > 150
        ? "#28251f"
        : "white";
    ctx.fillText(label, lx + 4 * unit, ly + 12 * unit);
  }
  ctx.restore();
}
