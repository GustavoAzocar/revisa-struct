import { makeReferenceRegion } from "./finding-references.js";

const clamp = (n) => Math.min(1, Math.max(0, n));

export function connectComparisonEvidence({ panel, paper, overlay, onDecision, beforePick = () => {} }) {
  const pick = panel.querySelector("#evidence-region");
  const wholePage = panel.querySelector("#evidence-whole-page");
  const description = panel.querySelector("#evidence-description");
  const reason = panel.querySelector("#evidence-reason");
  const verify = panel.querySelector("#evidence-verify");
  const reopen = panel.querySelector("#evidence-reopen");
  let context = {}, picking = false, drag, region;

  function canRecord() {
    return Boolean(context.finding && context.identity && context.page && context.ready);
  }

  function point(event) {
    const box = paper.getBoundingClientRect();
    return [clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height)];
  }

  function refresh() {
    const visible = drag?.region ?? region;
    overlay.hidden = !visible;
    if (visible) {
      const [x, y, right, bottom] = visible;
      Object.assign(overlay.style, {
        left: x * 100 + "%", top: y * 100 + "%",
        width: (right - x) * 100 + "%", height: (bottom - y) * 100 + "%",
      });
    }
    const usable = canRecord();
    panel.hidden = !context.finding || !context.comparing;
    paper.classList.toggle("evidence-selecting", picking);
    pick.setAttribute("aria-pressed", String(picking));
    pick.textContent = picking ? "Cancelar seleção" : "Selecionar região";
    pick.disabled = !usable;
    wholePage.disabled = !usable || !region;
    reason.disabled = !usable;
    const decisionReady = usable && !picking && Boolean(reason.value.trim());
    verify.disabled = !decisionReady || context.finding?.status === "Verificado";
    reopen.disabled = !decisionReady || context.finding?.status === "Aberto";
    description.textContent = !context.page ? "Selecione uma página comparada." :
      !context.identity ? "A identificação deste PDF está indisponível." :
      context.identity.name + " · p. " + context.page + " · " +
        (picking ? "Arraste sobre o detalhe." : region ? "Região selecionada" : "Página inteira");
  }

  function endSelection() {
    const pointer = drag?.pointer;
    drag = null;
    picking = false;
    if (pointer !== undefined && paper.hasPointerCapture(pointer)) paper.releasePointerCapture(pointer);
  }

  function cancel() {
    if (!picking) return;
    endSelection();
    refresh();
  }

  pick.onclick = () => {
    if (picking) cancel();
    else if (canRecord()) {
      beforePick();
      picking = true;
      refresh();
    }
  };
  wholePage.onclick = () => {
    endSelection();
    region = null;
    refresh();
  };
  reason.oninput = refresh;
  function submit(status) {
    if (!canRecord() || picking || !reason.value.trim()) return;
    const evidence = { ...context.identity, page: context.page, region: region ?? null };
    if (onDecision(status, reason.value.trim(), evidence)) {
      reason.value = "";
      refresh();
    }
  }
  verify.onclick = () => submit("Verificado");
  reopen.onclick = () => submit("Aberto");

  paper.addEventListener("pointerdown", (event) => {
    if (!picking || !canRecord() || event.button !== 0 || !event.isPrimary || drag) return;
    event.preventDefault();
    drag = { pointer: event.pointerId, start: point(event) };
    paper.setPointerCapture(event.pointerId);
  });
  paper.addEventListener("pointermove", (event) => {
    if (event.pointerId !== drag?.pointer) return;
    drag.region = makeReferenceRegion(drag.start, point(event));
    refresh();
  });
  paper.addEventListener("pointerup", (event) => {
    if (event.pointerId !== drag?.pointer) return;
    const next = makeReferenceRegion(drag.start, point(event));
    const box = paper.getBoundingClientRect();
    if ((next[2] - next[0]) * box.width >= 3 && (next[3] - next[1]) * box.height >= 3)
      region = next;
    endSelection();
    refresh();
  });
  for (const type of ["pointercancel", "lostpointercapture"]) {
    paper.addEventListener(type, (event) => {
      if (event.pointerId === drag?.pointer) cancel();
    });
  }

  return {
    get picking() { return picking; },
    cancel,
    update(next) {
      const findingChanged = next.finding?.id !== context.finding?.id;
      if (findingChanged || next.page !== context.page || next.identity !== context.identity) {
        endSelection();
        region = null;
      }
      if (findingChanged || !next.comparing) reason.value = "";
      context = next;
      refresh();
    },
    show(next) {
      endSelection();
      region = next;
      refresh();
    },
  };
}
