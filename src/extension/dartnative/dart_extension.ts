import * as fs from "fs";
import * as path from "path";
import * as vs from "vscode";
import { isDartNativeProjectFolder } from "../../shared/dartnative/project_detection";
import { fsPath } from "../../shared/utils/fs";

// The Dart extension, which this extension is built from. Both register the same commands, views and
// language model tools, and the same debug type, so they can't run in the same window: whichever of the two
// activates second fails with "command '_dart.reloadExtension' already exists".
export const dartExtensionIdentifier = "Dart-Code.dart-code";

// The Flutter extension depends on the Dart extension: it is never on without it, and VS Code offers to turn
// it off together with the Dart extension.
export const flutterExtensionIdentifier = "Dart-Code.flutter";

/**
 * What to do about the Dart extension when this extension activates:
 * - "none": the Dart extension isn't enabled in this window, so start as usual.
 * - "stepAside": it is, in a workspace without a DartNative project, where it is the extension the user
 *   wants. Don't start, so that it works.
 * - "explain": it is, in a workspace with a DartNative project. Don't start, and tell the user how to turn
 *   the Dart extension off for this workspace.
 */
export type DartExtensionClash = "none" | "stepAside" | "explain";

export function dartExtensionClash(): DartExtensionClash {
	if (!vs.extensions.getExtension(dartExtensionIdentifier))
		return "none";
	return workspaceHasDartNativeProject() ? "explain" : "stepAside";
}

// Whether a workspace folder, or a folder directly inside one, is a DartNative project.
function workspaceHasDartNativeProject(): boolean {
	for (const workspaceFolder of vs.workspace.workspaceFolders || []) {
		const root = fsPath(workspaceFolder.uri);
		if (isDartNativeProjectFolder(root))
			return true;
		let children: fs.Dirent[];
		try {
			children = fs.readdirSync(root, { withFileTypes: true });
		} catch {
			continue;
		}
		const hasNestedProject = children.some((child) => child.isDirectory()
			&& !child.name.startsWith(".")
			&& isDartNativeProjectFolder(path.join(root, child.name)));
		if (hasNestedProject)
			return true;
	}
	return false;
}

const explainCommand = "dartnative.explainDartExtensionClash";
const explainedKey = "dartnative.explainedDartExtensionClash";

/**
 * Tells the user that DartNative is off in this workspace and how to turn the Dart extension off here.
 *
 * VS Code doesn't let one extension disable another, so the user has to do it. To make that hard to miss,
 * a dialog explains it the first time in each workspace, and a status bar item stays until it is done; it
 * opens the same explanation.
 */
export function explainDartExtensionClash(context: vs.ExtensionContext): void {
	context.subscriptions.push(vs.commands.registerCommand(explainCommand, showExplanation));

	const statusItem = vs.window.createStatusBarItem("dartnative.dartExtensionClash", vs.StatusBarAlignment.Left, 100);
	statusItem.name = "DartNative";
	statusItem.text = "$(warning) DartNative off";
	statusItem.tooltip = `The ${extensionsOn().names} on in this folder, so DartNative can't run. Click for how to fix it.`;
	statusItem.backgroundColor = new vs.ThemeColor("statusBarItem.warningBackground");
	statusItem.command = explainCommand;
	statusItem.show();
	context.subscriptions.push(statusItem);

	if (!context.workspaceState.get<boolean>(explainedKey)) {
		void context.workspaceState.update(explainedKey, true);
		void showExplanation();
	}
}

// The extensions that are on in this window, in words: the Dart extension, and the Flutter one if it is
// there too.
function extensionsOn(): { ids: string[]; short: string; names: string; them: string } {
	const flutterOn = !!vs.extensions.getExtension(flutterExtensionIdentifier);
	return flutterOn
		? { ids: [dartExtensionIdentifier, flutterExtensionIdentifier], short: "Dart and Flutter", names: "Dart and Flutter extensions are", them: "them" }
		: { ids: [dartExtensionIdentifier], short: "Dart", names: "Dart extension is", them: "it" };
}

async function showExplanation(): Promise<void> {
	const on = extensionsOn();
	const flutterOn = on.ids.length > 1;
	const showExtensions = `Show ${on.short}`;
	const choice = await vs.window.showWarningMessage(
		"DartNative is off in this folder",
		{
			detail: `The ${on.names} on here. DartNative is built from the Dart extension and uses the same commands, so it can't run beside it.\n\n`
				+ `Turn ${on.them} off for this folder only:\n`
				+ `1. Click "${showExtensions}".\n`
				+ "2. Next to Dart, click the gear icon and choose Disable (Workspace)."
				+ (flutterOn ? " VS Code then offers to disable Flutter too, which needs Dart: accept. If it doesn't, do the same for Flutter." : "")
				+ "\n"
				+ "3. Click Restart Extensions when VS Code shows it, or reload the window.\n\n"
				+ `Your other folders keep ${on.them}.`,
			modal: true,
		},
		showExtensions,
	);
	if (choice === showExtensions)
		await vs.commands.executeCommand("workbench.extensions.search", on.ids.map((id) => `@id:${id}`).join(" "));
}
