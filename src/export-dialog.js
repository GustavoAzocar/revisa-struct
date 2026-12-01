import { exportSelection, parseExportPages } from "./export-selection.js";
import { ref, statuses } from "./review.js";

const quantity = (count, singular, plural) => count + " " + (count === 1 ? singular : plural);

export function connectExportDialog(dialog) {
  const field = (id) => dialog.querySelector("#" + id);
  const form = dialog.querySelector("form");
  const mode = field("export-mode");
  const status = field("export-status");
  const pages = field("export-pages");
  const includeFree = field("export-free");
  const specific = field("export-specific");
  const list = field("export-findings");
  const summary = field("export-summary");
  const submit = field("confirm-export");
  for (const value of statuses) status.add(new Option(value, value));
  field("cancel-export").onclick = () => dialog.close("cancel");

  return function chooseExport(review, pageCount, format) {
    mode.value = "all";
    status.value = "";
    pages.value = "";
    includeFree.checked = true;
    specific.checked = false;
    field("export-dialog-title").textContent = format === "annotated"
      ? "Exportar PDF comentado" : "Exportar relatório avulso";
    const choices = document.createDocumentFragment();
    for (const finding of review.findings) {
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = String(finding.id);
      const label = document.createElement("label");
      const text = ref(finding.id) + " · p. " + finding.page + " · " + finding.status +
        (finding.comment ? " · " + finding.comment.slice(0, 120) : "");
      label.append(input, text);
      choices.append(label);
    }
    list.replaceChildren(choices);

    let selection, lastMode = mode.value;
    function refresh() {
      const filtered = mode.value === "filtered";
      if (lastMode !== mode.value) includeFree.checked = !filtered;
      lastMode = mode.value;
      field("export-filters").hidden = !filtered;
      list.hidden = !specific.checked;
      field("export-pages-policy").textContent = format === "report"
        ? "O relatório avulso reúne textos e recortes dos itens selecionados."
        : filtered ? "O PDF comentado inclui as páginas originais dos itens selecionados."
          : "O PDF comentado inclui todas as páginas originais.";
      try {
        const selectedIds = filtered && specific.checked
          ? new Set([...list.querySelectorAll("input:checked")].map(({ value }) => Number(value)))
          : null;
        selection = exportSelection(review, pageCount, {
          mode: mode.value, status: status.value, pages: filtered ? parseExportPages(pages.value, pageCount) : null,
          findings: selectedIds, includeFree: includeFree.checked,
        });
        const count = selection.review.findings.length;
        const marks = selection.review.marks.length;
        submit.disabled = filtered && !count && !marks;
        summary.textContent = submit.disabled ? "Nenhum item selecionado para exportação." :
          quantity(count, "apontamento", "apontamentos") + " · " +
            quantity(marks, "marca", "marcas") + ", " + quantity(selection.freeCount, "livre", "livres") +
            (format === "annotated" ? " · " + quantity(selection.pages.length, "página", "páginas") + " da origem" : "");
      } catch (error) {
        selection = null;
        submit.disabled = true;
        summary.textContent = error.message;
      }
    }

    form.oninput = refresh;
    form.onsubmit = (event) => {
      event.preventDefault();
      if (selection && !submit.disabled) dialog.close("export");
    };
    refresh();
    dialog.returnValue = "cancel";
    return new Promise((resolve) => {
      dialog.addEventListener("close", () => {
        form.oninput = form.onsubmit = null;
        list.replaceChildren();
        resolve(dialog.returnValue === "export" ? selection : null);
      }, { once: true });
      dialog.showModal();
    });
  };
}
