const storageKey = "revisastruct.reviewer";
const normalizeName = (input) => typeof input === "string" ? input.trim().slice(0, 100) : "";

export function createReviewerPreference(storage = () => localStorage) {
  let name = "";
  try {
    name = normalizeName(storage().getItem(storageKey));
  } catch {
    // The reviewer can still be identified for this session.
  }
  return {
    get name() { return name; },
    save(input) {
      name = normalizeName(input);
      try {
        if (name) storage().setItem(storageKey, name);
        else storage().removeItem(storageKey);
        return true;
      } catch {
        return false;
      }
    },
  };
}

export function connectReviewerProfile({ beforeOpen, message }) {
  const profile = createReviewerPreference();
  const button = document.getElementById("reviewer-profile");
  const dialog = document.getElementById("reviewer-dialog");
  const input = document.getElementById("reviewer-name");
  function render() {
    button.textContent = "Revisor · " + (profile.name || "não definido");
    button.title = button.textContent;
  }
  render();
  button.onclick = () => {
    beforeOpen();
    input.value = profile.name;
    dialog.showModal();
    input.focus();
  };
  document.getElementById("reviewer-cancel").onclick = () => dialog.close();
  document.getElementById("reviewer-settings").onsubmit = (event) => {
    event.preventDefault();
    const saved = profile.save(input.value);
    render();
    dialog.close();
    message(saved
      ? (profile.name ? "Nome do revisor salvo neste dispositivo." : "Nome do revisor removido deste dispositivo.")
      : "Nome atualizado apenas para esta sessão. O armazenamento local não está disponível.");
  };
  return profile;
}
