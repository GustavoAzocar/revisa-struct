import { isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readFile, writeFile } from "@tauri-apps/plugin-fs";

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

export async function deliver(blob, name, sourcePath) {
  if (isTauri()) {
    const path = await save({
      defaultPath: name,
      filters: [{ name, extensions: [name.split(".").pop()] }],
    });
    if (!path) return false;
    if (sourcePath && path.toLowerCase() === sourcePath.toLowerCase())
      throw Error("Escolha outro nome para preservar o PDF original.");
    await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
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
