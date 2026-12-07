import { strict as assert } from "assert";
import * as vs from "vscode";
import { fsPath } from "../../shared/utils/fs";
import { activate, activateWithoutAnalysis, closeAllOpenFiles, currentDoc, emptyFile, validateExpectedEnv as ensureExpectedEnvVariables, privateApi, sb, setConfigForTest } from "../helpers";

describe("MCP server", () => {
	let originalCapabilitiesVersion: string;

	beforeEach(async function () {
		await activateWithoutAnalysis(null);
		originalCapabilitiesVersion = privateApi.dartCapabilities.version;
		if (!privateApi.mcpServerProvider)
			this.skip();
	});

	afterEach(() => {
		privateApi.dartCapabilities.version = originalCapabilitiesVersion;
	});

	function getExcludedTools(server: vs.McpServerDefinition): string[] {
		const stdIoServer = server as vs.McpStdioServerDefinition;
		const args = stdIoServer.args;
		const excludedTools: string[] = [];
		for (let i = 0; i < args.length - 1; i++) {
			if (args[i] === "--exclude-tool") {
				const nextArg = args[i + 1];
				excludedTools.push(nextArg);
			}
		}
		return excludedTools;
	}

	it("sets expected dash env vars", async () => {
		privateApi.dartCapabilities.version = "3.10.0";

		const provider = privateApi.mcpServerProvider!;
		const servers = await provider.provideMcpServerDefinitions(new vs.CancellationTokenSource().token);
		const server = servers![0] as vs.McpStdioServerDefinition;

		// Just check some basics, there's another test for more specific values.
		ensureExpectedEnvVariables(server.env);
	});

	it("excludes the default DartNative tools", async () => {
		privateApi.dartCapabilities.version = "3.10.0";

		const provider = privateApi.mcpServerProvider!;
		const servers = await provider.provideMcpServerDefinitions(new vs.CancellationTokenSource().token);
		const excludedTools = getExcludedTools(servers![0]);
		assert.deepStrictEqual(excludedTools, [
			"analyze_files",
			"dartnative_fix",
			"dartnative_format",
			"run_tests",
			"flutter_driver_command",
			"get_app_logs",
			"get_selected_widget",
			"get_widget_tree",
			"launch_app",
			"list_devices",
			"list_running_apps",
			"set_widget_selection_mode",
			"stop_app",
		]);
	});

	it("merges excluded tools with defaults", async () => {
		privateApi.dartCapabilities.version = "3.10.0";

		await setConfigForTest("dart", "mcpServerTools", { tool1: false, tool2: true });

		const provider = privateApi.mcpServerProvider!;
		const servers = await provider.provideMcpServerDefinitions(new vs.CancellationTokenSource().token);
		const excludedTools = getExcludedTools(servers![0]);
		assert.deepStrictEqual(excludedTools, [
			"analyze_files",
			"dartnative_fix",
			"dartnative_format",
			"run_tests",
			"tool1",
			"flutter_driver_command",
			"get_app_logs",
			"get_selected_widget",
			"get_widget_tree",
			"launch_app",
			"list_devices",
			"list_running_apps",
			"set_widget_selection_mode",
			"stop_app",
		]);
	});

	it("allows default exclusions to be included", async () => {
		privateApi.dartCapabilities.version = "3.10.0";

		// eslint-disable-next-line camelcase
		await setConfigForTest("dart", "mcpServerTools", { tool1: false, tool2: true, run_tests: true });

		const provider = privateApi.mcpServerProvider!;
		const servers = await provider.provideMcpServerDefinitions(new vs.CancellationTokenSource().token);
		const excludedTools = getExcludedTools(servers![0]);
		assert.deepStrictEqual(excludedTools, [
			"analyze_files",
			"dartnative_fix",
			"dartnative_format",
			"tool1",
			"flutter_driver_command",
			"get_app_logs",
			"get_selected_widget",
			"get_widget_tree",
			"launch_app",
			"list_devices",
			"list_running_apps",
			"set_widget_selection_mode",
			"stop_app",
		]);
	});

	it("does not pass --exclude-tool when unsupported", async () => {
		privateApi.dartCapabilities.version = "3.9.0";

		const provider = privateApi.mcpServerProvider!;
		const servers = await provider.provideMcpServerDefinitions(new vs.CancellationTokenSource().token);
		const excludedTools = getExcludedTools(servers![0]);
		assert.deepStrictEqual(excludedTools, []);
	});

	it("refreshes server definitions when DartNative MCP settings change", async () => {
		const provider = privateApi.mcpServerProvider!;
		const onDidChangeMcpServerDefinitions = provider.onDidChangeMcpServerDefinitions;
		assert.ok(onDidChangeMcpServerDefinitions);
		let changeCount = 0;
		const subscription = onDidChangeMcpServerDefinitions(() => changeCount++);

		await setConfigForTest("dartnative", "mcpServer", false);
		await setConfigForTest("dartnative", "mcpServerLogFile", "/tmp/dart-mcp-server.log");
		// eslint-disable-next-line camelcase
		await setConfigForTest("dartnative", "mcpServerTools", { run_tests: true });

		subscription.dispose();
		assert.equal(changeCount, 3);
	});
});

describe("MCP tools", () => {
	beforeEach(async function () {
		await activate(null);
		if (typeof vs.lm?.invokeTool !== "function")
			this.skip();
	});

	it("dartnative_format invokes editor.action.formatDocument", async () => {
		await closeAllOpenFiles();
		const formatDocument = sb.stub(vs.commands, "executeCommand").callThrough()
			.withArgs("editor.action.formatDocument").resolves();


		await vs.lm.invokeTool("dartnative_format", { input: { filePath: emptyFile.path }, toolInvocationToken: undefined });

		const doc = currentDoc();
		assert.equal(fsPath(doc.uri), fsPath(emptyFile));
		assert.ok(formatDocument.calledOnce, "formatDocument should have been called");
		assert.equal(doc.isDirty, false);
	});

	it("dartnative_fix with filePath invokes editor.action.fixAll", async () => {
		await closeAllOpenFiles();
		const fixAll = sb.stub(vs.commands, "executeCommand").callThrough()
			.withArgs("editor.action.fixAll").resolves();

		await vs.lm.invokeTool("dartnative_fix", { input: { filePath: emptyFile.path }, toolInvocationToken: undefined });

		const doc = currentDoc();
		assert.equal(fsPath(doc.uri), fsPath(emptyFile));
		assert.ok(fixAll.calledOnce, "fixAll should have been called");
		assert.equal(doc.isDirty, false);
	});

	it("dartnative_fix without filePath invokes dart.edit.fixAllInWorkspace", async () => {
		const fixAllInWorkspace = sb.stub(vs.commands, "executeCommand").callThrough()
			.withArgs("dart.edit.fixAllInWorkspace").resolves();

		await vs.lm.invokeTool("dartnative_fix", { input: {}, toolInvocationToken: undefined });

		assert.ok(fixAllInWorkspace.calledOnce, "fixAllInWorkspace should be called");
	});
});
