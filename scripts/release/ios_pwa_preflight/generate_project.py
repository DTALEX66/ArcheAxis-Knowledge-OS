"""Deterministic QA-only iOS Simulator project. No app/WKWebView product or SDK download."""
from pathlib import Path
import json
import shutil
import sys
import xml.etree.ElementTree as ET

NAMES = ("AAOSProbeApp.swift", "AAOSInstalledWebUI.swift")
APP, TEST, PROJECT = "AAOSQAProbe", "AAOSQAProbeUITests", "AAOSQAProbe"
APP_ID, TEST_ID = "org.archeaxis.qasimulator.probe", "org.archeaxis.qasimulator.probe.uitests"
def oid(n): return f"{n:024X}"

def dump(value, level=0):
    """OpenStep-format strings are quoted; Xcode checks the generated project."""
    space = "\t" * level
    if isinstance(value, dict):
        return "{\n" + "".join(space + "\t"+dump(str(k))+" = "+dump(v,level+1)+";\n" for k,v in value.items()) + space + "}"
    if isinstance(value, list):
        return "(\n" + "".join(space+"\t"+dump(x,level+1)+",\n" for x in value) + space+")"
    if isinstance(value, int): return str(value)
    if isinstance(value, str): return json.dumps(value, ensure_ascii=False)
    raise TypeError(type(value))

def project_data():
    o={}
    def obj(n,isa,**kw):
        o[oid(n)]={"isa":isa,**kw};return oid(n)
    app_src=obj(1,"PBXFileReference",lastKnownFileType="sourcecode.swift",path=NAMES[0],sourceTree="<group>")
    test_src=obj(2,"PBXFileReference",lastKnownFileType="sourcecode.swift",path=NAMES[1],sourceTree="<group>")
    app_ref=obj(3,"PBXFileReference",explicitFileType="wrapper.application",includeInIndex=0,path=APP+".app",sourceTree="BUILT_PRODUCTS_DIR")
    test_ref=obj(4,"PBXFileReference",explicitFileType="wrapper.cfbundle",includeInIndex=0,path=TEST+".xctest",sourceTree="BUILT_PRODUCTS_DIR")
    a_build=obj(5,"PBXBuildFile",fileRef=app_src)
    t_build=obj(6,"PBXBuildFile",fileRef=test_src)
    a_sources=obj(7,"PBXSourcesBuildPhase",buildActionMask=2147483647,files=[a_build],runOnlyForDeploymentPostprocessing=0)
    t_sources=obj(8,"PBXSourcesBuildPhase",buildActionMask=2147483647,files=[t_build],runOnlyForDeploymentPostprocessing=0)
    a_frameworks=obj(9,"PBXFrameworksBuildPhase",buildActionMask=2147483647,files=[],runOnlyForDeploymentPostprocessing=0)
    t_frameworks=obj(10,"PBXFrameworksBuildPhase",buildActionMask=2147483647,files=[],runOnlyForDeploymentPostprocessing=0)
    a_resources=obj(11,"PBXResourcesBuildPhase",buildActionMask=2147483647,files=[],runOnlyForDeploymentPostprocessing=0)
    t_resources=obj(12,"PBXResourcesBuildPhase",buildActionMask=2147483647,files=[],runOnlyForDeploymentPostprocessing=0)
    products=obj(13,"PBXGroup",children=[app_ref,test_ref],name="Products",sourceTree="<group>")
    main=obj(14,"PBXGroup",children=[app_src,test_src,products],sourceTree="<group>")
    project_settings={"SDKROOT":"iphonesimulator","SUPPORTED_PLATFORMS":"iphonesimulator","IPHONEOS_DEPLOYMENT_TARGET":"17.0","SWIFT_VERSION":"5.0","CODE_SIGNING_ALLOWED":"NO","CLANG_ENABLE_MODULES":"YES","TARGETED_DEVICE_FAMILY":"1,2","SWIFT_OPTIMIZATION_LEVEL":"-Onone"}
    target_settings={"GENERATE_INFOPLIST_FILE":"YES","PRODUCT_NAME":"$(TARGET_NAME)","MARKETING_VERSION":"1.0","CURRENT_PROJECT_VERSION":"1"}
    configs=[]
    for n,settings in [(15,project_settings),(16,{**target_settings,"PRODUCT_BUNDLE_IDENTIFIER":APP_ID,"INFOPLIST_KEY_UILaunchScreen_Generation":"YES","INFOPLIST_KEY_UIApplicationSceneManifest_Generation":"YES","ENABLE_TESTABILITY":"YES"}),(17,{**target_settings,"PRODUCT_BUNDLE_IDENTIFIER":TEST_ID,"TEST_TARGET_NAME":APP})]:
        cfg=obj(n,"XCBuildConfiguration",buildSettings=settings,name="Debug")
        configs.append(obj(n+3,"XCConfigurationList",buildConfigurations=[cfg],defaultConfigurationIsVisible=0,defaultConfigurationName="Debug"))
    root, a_target, t_target=oid(21),oid(22),oid(23)
    proxy=obj(24,"PBXContainerItemProxy",containerPortal=root,proxyType=1,remoteGlobalIDString=a_target,remoteInfo=APP)
    dependency=obj(25,"PBXTargetDependency",target=a_target,targetProxy=proxy)
    obj(22,"PBXNativeTarget",buildConfigurationList=configs[1],buildPhases=[a_sources,a_frameworks,a_resources],buildRules=[],dependencies=[],name=APP,productName=APP,productReference=app_ref,productType="com.apple.product-type.application")
    obj(23,"PBXNativeTarget",buildConfigurationList=configs[2],buildPhases=[t_sources,t_frameworks,t_resources],buildRules=[],dependencies=[dependency],name=TEST,productName=TEST,productReference=test_ref,productType="com.apple.product-type.bundle.ui-testing")
    obj(21,"PBXProject",attributes={"LastUpgradeCheck":"2600","TargetAttributes":{a_target:{"CreatedOnToolsVersion":"26.0"},t_target:{"CreatedOnToolsVersion":"26.0","TestTargetID":a_target}}},buildConfigurationList=configs[0],compatibilityVersion="Xcode 14.0",developmentRegion="en",hasScannedForEncodings=0,knownRegions=["en","Base"],mainGroup=main,productRefGroup=products,projectDirPath="",projectRoot="",targets=[a_target,t_target])
    return {"archiveVersion":1,"classes":{},"objectVersion":56,"objects":o,"rootObject":root}

def scheme_data():
    def ref(parent,ident,name,suffix):
        ET.SubElement(parent,"BuildableReference",BuildableIdentifier="primary",BlueprintIdentifier=oid(ident),BuildableName=name+suffix,BlueprintName=name,ReferencedContainer="container:"+PROJECT+".xcodeproj")
    val=ET.Element("Scheme",LastUpgradeVersion="2600",version="1.7")
    build=ET.SubElement(val,"BuildAction",parallelizeBuildables="NO",buildImplicitDependencies="YES")
    entries=ET.SubElement(build,"BuildActionEntries")
    for ident,name,suffix in ((22,APP,".app"),(23,TEST,".xctest")):
        ref(ET.SubElement(entries,"BuildActionEntry",buildForTesting="YES",buildForRunning="YES" if ident==22 else "NO",buildForProfiling="NO",buildForArchiving="NO",buildForAnalyzing="NO"),ident,name,suffix)
    test=ET.SubElement(val,"TestAction",buildConfiguration="Debug",selectedDebuggerIdentifier="",selectedLauncherIdentifier="Xcode.IDEFoundation.Launcher.PosixSpawn",shouldUseLaunchSchemeArgsEnv="YES")
    testables=ET.SubElement(test,"Testables")
    ref(ET.SubElement(testables,"TestableReference",skipped="NO",parallelizable="NO"),23,TEST,".xctest")
    ref(ET.SubElement(test,"MacroExpansion"),22,APP,".app")
    launch=ET.SubElement(val,"LaunchAction",buildConfiguration="Debug",selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB",selectedLauncherIdentifier="Xcode.DebuggerFoundation.Launcher.LLDB",launchStyle="0",useCustomWorkingDirectory="NO",ignoresPersistentStateOnLaunch="NO",debugDocumentVersioning="YES",debugServiceExtension="internal",allowLocationSimulation="NO")
    ref(ET.SubElement(launch,"BuildableProductRunnable",runnableDebuggingMode="0"),22,APP,".app")
    ET.SubElement(val,"AnalyzeAction",buildConfiguration="Debug")
    ET.SubElement(val,"ArchiveAction",buildConfiguration="Debug",revealArchiveInOrganizer="NO")
    return val

def generate(out):
    out=Path(out).resolve()
    out.mkdir(parents=True,exist_ok=False)
    for name in NAMES: shutil.copyfile(Path(__file__).resolve().parent/name,out/name)
    p=out/(PROJECT+".xcodeproj")
    sd=p/"xcshareddata"/"xcschemes";sd.mkdir(parents=True)
    (p/"project.pbxproj").write_text("// !$*UTF8*$!\n"+dump(project_data())+"\n",encoding="utf-8")
    ET.ElementTree(scheme_data()).write(sd/(PROJECT+".xcscheme"),encoding="utf-8",xml_declaration=True)
    return p

if __name__=="__main__":
    if len(sys.argv)!=2: raise SystemExit("usage: generate_project.py NEW_TEMP_DIR")
    print(generate(sys.argv[1]))
