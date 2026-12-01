import { invoke, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readFile } from "@tauri-apps/plugin-fs";

export async function choose(
  input,
  filter = { name: "PDF ou revisão", extensions: ["pdf", "revisa"] },
) {
  if (!isTauri()) {
    input.click();
    return;
  }
  const path = await open({
    filters: [filter],
  });
  if (path)
    return {
      bytes: await readFile(path),
      name: path.split(/[/\\]/).pop(),
      path,
    };
}

const sources = new WeakMap();

async function protectedSource(sourcePdf) {
  let hash = sources.get(sourcePdf);
  if (!hash) {
    hash = await invoke("draft_fingerprint", sourcePdf);
    sources.set(sourcePdf, hash);
  }
  return {
    "revisa-source-sha256": hash,
    "revisa-source-size": String(sourcePdf.byteLength),
  };
}

export async function deliver(blob, name, sourcePath, sourcePdf) {
  if (isTauri()) {
    const extension = name.split(".").pop();
    const path = await save({
      defaultPath: name,
      filters: [{ name, extensions: [extension] }],
    });
    if (!path) return false;
    const source = sourcePath ? { "revisa-source": encodeURIComponent(sourcePath) }
      : sourcePdf && extension === "pdf" ? await protectedSource(sourcePdf) : {};
    await invoke("save_atomic", new Uint8Array(await blob.arrayBuffer()), {
      headers: {
        "revisa-destination": encodeURIComponent(path),
        "revisa-extension": extension,
        ...source,
      },
    });
  } else {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  return true;
}
