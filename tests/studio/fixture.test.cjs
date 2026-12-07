const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {build}=require("./build.cjs");
const {validate}=require("../../.github/components/source/build/archive.cjs");
test("builds local Studio fixtures",()=>{const out=path.resolve("build/artifacts/tests/studio");build(out);assert.match(fs.readFileSync(path.join(out,"Project.rbxlx"),"utf8"),/class="ModuleScript"/);});
test("rejects unsafe model source",()=>{assert.throws(()=>validate({name:"Example",sources:["../bad"]}));});

const {mountedSources}=require("../../dependencies/packages/checks/preflightChecker/robloxSources.cjs");
test("Roblox analyzer membership follows generated mounted module paths",()=>{
    const root=path.resolve(".");
    const map={className:"DataModel",children:[{className:"ReplicatedStorage",children:[
        {className:"ModuleScript",filePaths:["source/Independent/init.luau"],children:[{className:"ModuleScript",filePaths:["source/Independent/Child.luau"]}]},
        {className:"Folder",children:[{className:"ModuleScript",filePaths:["tests/probes/Test.luau"]}]}
    ]}]};
    const files=mountedSources(map,root);
    assert.deepEqual([...files],[path.join(root,"source/Independent/init.luau"),path.join(root,"source/Independent/Child.luau"),path.join(root,"tests/probes/Test.luau")]);
    assert.equal(files.has(path.join(root,"dependencies/packages/tool.luau")),false);
    assert.throws(()=>mountedSources({className:"DataModel",children:[{className:"ModuleScript",filePaths:["../escape.luau"]}]},root));
});


test("Roblox analyzer diagnostics retain physical source paths for changed-file matching", () => {
    const { diagnosticSource } = require("../../dependencies/packages/checks/preflightChecker/robloxSources.cjs");
    const file = "source/Independent/Matrix.luau";
    assert.equal(diagnosticSource(file + " [game/ReplicatedStorage/Independent/Matrix]"), file);
    assert.equal(diagnosticSource("C:\\workspace\\source\\Module.luau [game/ReplicatedStorage/Module]"), "C:\\workspace\\source\\Module.luau");
    assert.equal(diagnosticSource(file), file);
    assert.equal(diagnosticSource(file + " [unrelated]"), file + " [unrelated]");
    assert.equal(new Set([file]).has(diagnosticSource(file + " [game/ReplicatedStorage/NetworkerTests/Matrix]")), true);
});

test("sourcemap mounts native alias configuration with each relocated package", t => {
    const os = require("node:os");
    const {generate} = require("../../.vscode/config/luau/generate-sourcemap.cjs");
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "scaffold-alias-fixture-"));
    t.after(() => fs.rmSync(root, {recursive: true, force: true}));
    function write(file, content) {
        const target = path.join(root, file);
        fs.mkdirSync(path.dirname(target), {recursive: true});
        fs.writeFileSync(target, content);
    }
    write("config/roblox/sourcemap.json", JSON.stringify({
        "@game/ReplicatedStorage/Deep/Relocated": "source/Package",
        "@game/ReplicatedStorage/OtherCopy": "source/Package",
    }));
    const config = "source/Package/.config.luau";
    write(config, 'return {luau = {aliases = {Private = "./Private"}}}');
    write("source/Package/init.luau", "return true");
    write("source/Package/Private/Child.luau", "return 42");
    write("source/Package/Types/Probe.luau", 'return require("@Private/Child")');
    const {children: [storage]} = generate(root);
    for (const installed of [storage.children[0].children[0], storage.children[1]]) {
        assert.equal(installed.className, "ModuleScript");
        assert.deepEqual(installed.children.find(child => child.name === ".config"), {
            name: ".config", className: "ModuleScript", filePaths: [config],
        });
        assert.ok(installed.children.some(child => child.name === "Private"));
    }
});
