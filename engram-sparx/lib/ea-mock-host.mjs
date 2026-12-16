// @ts-check
// The globals of the EA scripting console in the mock: Repository, Session and COMObject (Scripting.FileSystemObject).

/**
 * The console globals of one mock, over its shared state `s` (settings, output, opened, files, byId, lastError,
 * closed, treeSelected, alive). Console closed: RefreshModelView, ReloadPackage, RefreshOpenDiagrams and OpenDiagram
 * end the run (see createEaMock).
 * @param {any} s
 * @param {{ models: any, selected: any, selectPackage: boolean, fileSystem: boolean, view: (record: any) => any }} options
 * @returns {{ Repository: any, Session: any, COMObject: Function }}
 */
export function createConsole(s, { models, selected, selectPackage, fileSystem, view }) {
  const { settings, output, opened, files, byId, alive } = s;
  const closes = (name) => () => { if (!s.closed) s.closed = name; alive(); };
  const live = (map, id, what) => { const o = map.get(id); if (!o || o.$deleted) throw new Error(`${what} ${id} not found`); return view(o); };
  const Repository = {
    Models: models,
    GetTreeSelectedPackage: () => (selectPackage ? s.treeSelected ?? selected : null),
    GetLastError: () => s.lastError,
    GetPackageByID: (id) => live(byId.packages, id, "package"),
    GetElementByID: (id) => live(byId.elements, id, "element"),
    GetConnectorByID: (id) => live(byId.connectors, id, "connector"),
    GetDiagramByID: (id) => live(byId.diagrams, id, "diagram"),
    WriteOutput: (tab, msg) => { output.push(String(msg)); },
    RefreshModelView: closes("RefreshModelView"),
    ReloadPackage: closes("ReloadPackage"),
    RefreshOpenDiagrams: closes("RefreshOpenDiagrams"),
    OpenDiagram: (id) => { opened.push(id); closes("OpenDiagram")(); },
  };
  for (const [k, fn] of Object.entries(Repository)) if (typeof fn === "function") Repository[k] = (...a) => { alive(); return fn(...a); };
  const Session = { Output: (msg) => { alive(); output.push(String(msg)); } };
  function COMObject(progId) {
    alive();
    if (!fileSystem || progId !== "Scripting.FileSystemObject") throw new Error("COMObject is not available in the mock");
    return {
      GetSpecialFolder: () => "C:\\Temp",
      FileExists: (p) => files.has(p),
      OpenTextFile(p, mode) {
        if (mode !== 1) throw new Error("mock: only reading is supported");
        if (!files.has(p)) throw new Error(`File not found: ${p}`);
        return { ReadAll: () => files.get(p).text, Close: () => {} };
      },
      CreateTextFile(p, overwrite, unicode) {
        if (settings.failFileSystem) throw new Error("Permission denied");
        if (files.has(p) && !overwrite) throw new Error("File already exists");
        if (files.has(p)) throw new Error(`mock: ${p} would be overwritten`);
        const file = { text: "", unicode, closed: false };
        files.set(p, file);
        return { Write: (t) => { file.text += t; }, Close: () => { file.closed = true; } };
      },
    };
  }
  return { Repository, Session, COMObject };
}
