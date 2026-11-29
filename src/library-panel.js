import { choose, deliver } from "./io.js";
import {
  createModel,
  createPreset,
  kitByteLimit,
  kitText,
  mergeKit,
  nameKey,
  readKit,
} from "./library.js";

const storageKey = "revisastruct.tool-library";
const $ = (id) => document.getElementById(id);
const describe = (item) =>
  item.type === "preset"
    ? "Estilo · " + item.kind
    : "Modelo · " + item.marks.length + " marcas";

export function connectLibrary({ canApply, tool, modelSource, use }) {
  const dialog = $("tool-library");
  let items = [];
  let editor = null;
  let pending = null;

  function notice(message = "") {
    $("library-notice").textContent = message;
    $("library-notice").hidden = !message;
  }

  function resetForms() {
    editor = pending = null;
    $("library-edit").hidden = $("kit-preview").hidden = true;
  }

  function readStorage() {
    try {
      const stored = localStorage.getItem(storageKey);
      items = stored ? readKit(stored) : [];
    } catch (error) {
      notice("Falha ao abrir a biblioteca local. " + error.message);
    }
  }

  function persist(next) {
    const contents = kitText(next);
    try {
      localStorage.setItem(storageKey, contents);
    } catch {
      throw Error("O armazenamento local não permitiu salvar a biblioteca.");
    }
    items = readKit(contents);
  }

  function attempt(action) {
    try {
      action();
    } catch (error) {
      notice(error.message);
    }
  }

  function action(label, handler, disabled = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.disabled = disabled;
    button.onclick = handler;
    return button;
  }

  function reorder(index, offset) {
    attempt(() => {
      const next = [...items];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      persist(next);
      render(index + offset);
    });
  }

  function remove(index) {
    if (!confirm("Remover “" + items[index].name + "” da biblioteca?")) return;
    attempt(() => {
      persist(items.filter((_, i) => i !== index));
      resetForms();
      render();
      notice("Item removido da biblioteca.");
    });
  }

  function render(focusIndex) {
    const list = $("library-items");
    const available = canApply();
    $("save-preset").disabled = !available || !tool();
    $("save-model").disabled = !available || !modelSource();
    $("save-model").title =
      "O modelo usa as marcas do apontamento na folha atual.";
    $("export-kit").disabled = !items.length;
    $("empty-library").hidden = !!items.length;
    list.replaceChildren();
    items.forEach((item, index) => {
      const row = document.createElement("li");
      row.className = "library-item";
      const apply = action(
        item.name,
        () =>
          attempt(() => {
            use(item);
            dialog.close();
          }),
        !available,
      );
      apply.className = "library-use";
      apply.setAttribute("aria-label", "Usar " + item.name);
      if (!available) apply.title = "Abra um PDF para usar este item.";
      const details = document.createElement("small");
      details.textContent = describe(item);
      if (item.type === "preset") {
        const sample = document.createElement("span");
        sample.className = "style-sample";
        sample.style.backgroundColor = item.style.color;
        details.prepend(sample);
      }
      apply.append(details);
      const rename = action("Editar", () => begin({ item, index }));
      rename.setAttribute("aria-label", "Editar " + item.name);
      const up = action("↑", () => reorder(index, -1), index === 0);
      up.setAttribute("aria-label", "Mover " + item.name + " para cima");
      const down = action(
        "↓",
        () => reorder(index, 1),
        index === items.length - 1,
      );
      down.setAttribute("aria-label", "Mover " + item.name + " para baixo");
      const erase = action("Remover", () => remove(index));
      erase.setAttribute("aria-label", "Remover " + item.name);
      row.append(apply, rename, up, down, erase);
      list.append(row);
      if (index === focusIndex) rename.focus();
    });
  }

  function open() {
    notice();
    resetForms();
    readStorage();
    render();
    if (!dialog.open) dialog.showModal();
  }

  function begin(draft) {
    resetForms();
    notice();
    editor = draft;
    const isModel = draft.item?.type === "model" || !!draft.model;
    $("library-edit-title").textContent = draft.item
      ? "Editar item"
      : isModel
        ? "Guardar modelo desta folha"
        : "Guardar estilo";
    $("library-name").value = draft.item?.name ?? "";
    $("model-comment-label").hidden = !isModel;
    $("model-comment").value = draft.item?.comment ?? "";
    $("model-callouts-label").hidden = !draft.model?.marks.some(
      (mark) => mark.kind === "Chamada" && mark.text,
    );
    $("model-callouts").checked = false;
    $("library-edit").hidden = false;
    $("library-name").focus();
  }

  $("open-library").onclick = open;
  $("close-library").onclick = () => dialog.close();
  $("cancel-library-edit").onclick = resetForms;
  $("cancel-import").onclick = resetForms;
  $("save-preset").onclick = () => begin({ preset: tool() });
  $("save-model").onclick = () => begin({ model: modelSource() });
  $("library-edit").onsubmit = (event) => {
    event.preventDefault();
    if (!editor) return;
    attempt(() => {
      const name = $("library-name").value;
      const comment = $("model-comment").value;
      const { model, preset, item, index } = editor;
      let entry;
      if (item)
        entry = { ...item, name, ...(item.type === "model" && { comment }) };
      else if (model)
        entry = createModel(
          name,
          model.marks,
          model.size,
          comment,
          $("model-callouts").checked,
        );
      else entry = createPreset(name, preset);
      const next = [...items];
      if (item) next[index] = entry;
      else next.push(entry);
      persist(next);
      resetForms();
      render(index ?? items.length - 1);
      notice("Item salvo na biblioteca.");
    });
  };

  function preview(data) {
    if (!dialog.open) return;
    if (data.byteLength > kitByteLimit)
      throw Error("O kit ultrapassa o limite de 1 MiB.");
    let contents;
    try {
      contents = new TextDecoder("utf-8", { fatal: true }).decode(data);
    } catch {
      throw Error("O kit deve estar codificado em UTF-8.");
    }
    const next = readKit(contents);
    resetForms();
    notice();
    if (!next.length) throw Error("O kit não tem itens para importar.");
    pending = next;
    const names = new Set(items.map((item) => nameKey(item.name)));
    const conflicts = next.some((item) => names.has(nameKey(item.name)));
    $("kit-conflict-label").hidden = !conflicts;
    $("kit-conflict").value = "keep";
    const list = $("kit-items");
    list.replaceChildren();
    for (const item of next) {
      const row = document.createElement("li");
      const clash = names.has(nameKey(item.name)) ? " · já existe" : "";
      row.textContent = item.name + " · " + describe(item) + clash;
      list.append(row);
    }
    $("kit-preview").hidden = false;
  }

  async function fileAction(button, operation) {
    button.disabled = true;
    try {
      await operation();
    } catch (error) {
      notice(error.message);
    } finally {
      button.disabled = false;
    }
  }

  $("import-kit").onclick = (event) =>
    fileAction(event.currentTarget, async () => {
      resetForms();
      const input = await choose($("kit-file"), {
        name: "Kit de ferramentas do RevisaStruct",
        extensions: ["revisakit", "json"],
      });
      if (input) preview(input.bytes);
    });
  $("kit-file").onchange = async (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    await fileAction($("import-kit"), async () => {
      if (file.size > kitByteLimit)
        throw Error("O kit ultrapassa o limite de 1 MiB.");
      preview(await file.arrayBuffer());
    });
  };
  $("kit-preview").onsubmit = (event) => {
    event.preventDefault();
    if (!pending) return;
    attempt(() => {
      persist(mergeKit(items, pending, $("kit-conflict").value));
      resetForms();
      render();
      notice("Importação concluída.");
    });
  };
  $("export-kit").onclick = (event) =>
    fileAction(event.currentTarget, async () => {
      const file = new Blob([kitText(items)], { type: "application/json" });
      if (await deliver(file, "RevisaStruct.revisakit"))
        notice("Kit exportado.");
    });
  window.addEventListener("storage", (event) => {
    if (event.key !== storageKey || !dialog.open) return;
    resetForms();
    notice("A biblioteca foi atualizada em outra janela.");
    readStorage();
    render();
  });

  return {
    capturePreset(mark) {
      open();
      begin({ preset: mark });
    },
  };
}
