import XCTest

private enum Unobserved: Error, CustomStringConvertible {
    case hold(String)
    var description: String {
        switch self { case .hold(let code): return "AAOS_IOS_PWA|HOLD|" + code }
    }
}

@MainActor
final class AAOSInstalledWebUI: XCTestCase {
    private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    private let home = XCUIApplication(bundleIdentifier: "com.apple.springboard") // probe only after official Home button
    private let files = XCUIApplication(bundleIdentifier: "com.apple.DocumentsApp")
    private let names = ["星环", "星环知识系统 · 手机伴侣 · V0.1 BETA"]
    private let ready = "本页当前应用的离线缓存完整。应用缓存不等于资料备份。"
    private let browserNote = "AAOS iOS Safari synthetic browser note"
    private let installedNote = "AAOS iOS PWA synthetic persisted note"
    private let pdfTitle = "AAOS-iOS-page2"
    private let srtTitle = "AAOS-iOS-cue2"
    private let pdfAnnotation = "AAOS iOS page 2 synthetic annotation"
    private let srtAnnotation = "AAOS iOS cue 2 synthetic annotation"

    override func setUpWithError() throws { continueAfterFailure = false }

    private func proof(_ name: String) { print("AAOS_IOS_PWA|PASS|" + name) }
    private func stop(_ name: String) throws -> Never { throw Unobserved.hold(name) }
    private func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name; a.lifetime = .keepAlways; add(a)
    }
    private func until(_ seconds: TimeInterval = 12, _ predicate: () -> Bool) -> Bool {
        let end = Date().addingTimeInterval(seconds)
        repeat {
            if predicate() { return true }
            RunLoop.current.run(until: Date().addingTimeInterval(0.2))
        } while Date() < end
        return predicate()
    }
    private func q(_ items: XCUIElementQuery, _ names: [String]) -> XCUIElementQuery {
        items.matching(NSPredicate(format: "label IN %@ OR identifier IN %@", names, names))
    }
    private func unique(_ groups: [XCUIElementQuery], names: [String], seconds: TimeInterval = 12) -> XCUIElement? {
        var item: XCUIElement?
        _ = until(seconds) {
            for group in groups {
                let hits = q(group,names).allElementsBoundByIndex.filter { $0.exists && $0.isHittable }
                if hits.count > 1 { return false }
                if hits.count == 1 { item = hits[0]; return true }
            }
            return false
        }
        return item
    }
    private func tap(_ groups: [XCUIElementQuery], _ names: [String], _ code: String) throws {
        guard let element = unique(groups,names:names) else { try stop(code) }
        element.tap()
    }
    private func text(_ web: XCUIElement, _ value: String, _ code: String, timeout: TimeInterval = 20) throws {
        let match = q(web.staticTexts,[value])
        guard until(timeout,{match.allElementsBoundByIndex.filter{$0.exists}.count==1}) else { try stop(code) }
    }
    private func web(_ app: XCUIApplication, _ code: String) throws -> XCUIElement {
        guard app.wait(for: .runningForeground, timeout: 20) else { try stop(code + "_FOREGROUND") }
        let all = app.webViews
        guard until(30,{all.allElementsBoundByIndex.filter{$0.exists}.count==1}) else { try stop(code + "_WEB_AX") }
        return all.element(boundBy: 0)
    }
    private func nav(_ web: XCUIElement, _ name: String) throws {
        try tap([web.buttons],[name],"PRODUCT_NAV_UNOBSERVED")
    }
    private func appButton(_ web: XCUIElement, _ name: String, _ code: String) throws {
        if let button=unique([web.buttons],names:[name],seconds:5){button.tap();return}
        // Scroll only the actually observed product web view to reveal a named control.
        for _ in 0..<2 { web.swipeUp();if let button=unique([web.buttons],names:[name],seconds:3){button.tap();return} }
        for _ in 0..<2 { web.swipeDown();if let button=unique([web.buttons],names:[name],seconds:3){button.tap();return} }
        try stop(code)
    }
    private func waitRow(_ web: XCUIElement, _ marker: String, _ code: String) throws -> XCUIElement {
        let match = web.buttons.matching(NSPredicate(format:"label CONTAINS %@",marker))
        var item: XCUIElement?
        guard until(20,{
            let hits=match.allElementsBoundByIndex.filter{$0.exists && $0.isHittable}
            if hits.count==1 { item=hits[0];return true }
            return false
        }), let row=item else { try stop(code) }
        return row
    }
    private func homeAndNavigation(_ web: XCUIElement) throws {
        try nav(web,"工作台")
        try text(web,"今天想探索什么？","PRODUCT_HOME")
        for label in ["工作台","我的资源","资料库","收集"] {
            guard unique([web.buttons],names:[label],seconds:4) != nil else { try stop("PRODUCT_FOUR_NAV") }
        }
    }
    private func cacheComplete(_ w: XCUIElement) throws {
        try homeAndNavigation(w)
        try appButton(w,"仅本机","DEVICE_ENTRY_UNOBSERVED")
        try text(w,"桌面交接","DEVICE_PAGE_UNOBSERVED")
        // Only a real current Service Worker controller can cause this source text.
        // Scroll the known web content, never fabricate its cache state.
        for _ in 0..<3 {
            if q(w.staticTexts,[ready]).allElementsBoundByIndex.filter({$0.exists}).count==1 { break }
            w.swipeUp()
        }
        try text(w,ready,"CURRENT_SW_CACHE_UNVERIFIED",timeout:30)
    }
    private func editable(_ w: XCUIElement, names: [String], placeholder: String, code: String) throws -> XCUIElement {
        let query=w.textViews.matching(NSPredicate(format:"label IN %@ OR identifier IN %@ OR placeholderValue == %@",names,names,placeholder))
        var result: XCUIElement?
        guard until(12,{
            let hits=query.allElementsBoundByIndex.filter{$0.exists && $0.isHittable}
            if hits.count==1 { result=hits[0];return true }; return false
        }), let item=result else { try stop(code) }
        return item
    }
    private func type(_ field: XCUIElement, _ marker: String, _ code: String) throws {
        field.tap();field.typeText(marker)
        guard field.value as? String == marker else { try stop(code) }
    }
    private func saveNote(_ w: XCUIElement, _ marker: String) throws {
        try nav(w,"收集")
        let input=try editable(w,names:["笔记、灵感与经验","note"],placeholder:"记录想法、心得或工作经验",code:"NOTE_FIELD_UNOBSERVED")
        try type(input,marker,"NOTE_VALUE_NOT_CONFIRMED")
        try appButton(w,"保存到手机","NOTE_SAVE_UNOBSERVED")
        try text(w,"交接队列","NOTE_QUEUE_NOT_OBSERVED")
        _ = try waitRow(w,marker,"NOTE_TRANSACTION_NOT_OBSERVED")
    }
    private func clickHomeIcon() throws {
        XCUIDevice.shared.press(.home)
        guard home.wait(for:.runningForeground,timeout:15) else { try stop("HOME_ACCESSIBILITY_UNAVAILABLE") }
        // Candidate system application proxy must actually be foreground; no private
        // invocation or synthetic icon. Swipe only observed Home screens if needed.
        var icon: XCUIElement?
        for _ in 0..<3 {
            icon=unique([home.icons,home.buttons],names:names,seconds:4)
            if icon != nil { break };home.swipeLeft()
        }
        guard let installed=icon else { try stop("HOME_ICON_UNOBSERVED") }
        shot("observed-home-icon")
        proof("HOME_ICON_OBSERVED")
        installed.tap()
    }
    private func installedApp() throws -> XCUIApplication {
        let id=ProcessInfo.processInfo.environment["AAOS_PWA_BUNDLE_ID"] ?? ""
        guard id.range(of:"^[A-Za-z0-9][A-Za-z0-9.-]{2,255}$",options:.regularExpression) != nil,
              !["com.apple.mobilesafari","com.apple.springboard","com.apple.DocumentsApp","org.archeaxis.qasimulator.probe","org.archeaxis.qasimulator.probe.uitests"].contains(id)
        else { try stop("STANDALONE_PROXY_NOT_OBSERVED") }
        // ID came from the unique added observed application via official CLI
        // metadata. Never launch an inferred Web App host or change its bindings.
        let app=XCUIApplication(bundleIdentifier:id)
        try clickHomeIcon()
        guard app.wait(for:.runningForeground,timeout:20),safari.state != .runningForeground
        else { try stop("STANDALONE_CONTEXT_UNOBSERVED") }
        return app
    }

    func testPrepareFixtureDownloads() throws {
        defer { shot("fixture-download-end") }
        safari.activate()
        let w=try web(safari,"FIXTURE_SAFARI")
        try text(w,"AAOS synthetic fixture files","FIXTURE_PAGE_UNOBSERVED")
        for label in ["Download PDF fixture","Download SRT fixture"] {
            try tap([w.links,w.buttons],[label],"FIXTURE_DOWNLOAD_LINK_UNOBSERVED")
            if let button=unique([safari.buttons],names:["Download","下载"],seconds:8) { button.tap() }
        }
        // The actual PWA Files picker, not this attempt alone, proves download.
        proof("FIXTURE_DOWNLOAD_UI_REQUESTS")
    }

    func testSafariInstall() throws {
        defer { shot("safari-install-end") }
        safari.activate()
        let w=try web(safari,"SAFARI")
        try homeAndNavigation(w)
        proof("SAFARI_BROWSER_REAL_SURFACE")
        try cacheComplete(w); proof("SAFARI_ACTIVE_CACHE")
        try saveNote(w,browserNote); proof("SAFARI_NOTE_SAVED")
        try homeAndNavigation(w)
        if let share=unique([safari.buttons],names:["Share","分享"],seconds:6) {share.tap()}
        else {
            try tap([safari.buttons],["Page Menu","页面菜单"],"SAFARI_PAGE_MENU_UNOBSERVED")
            try tap([safari.buttons,safari.cells],["Share","分享"],"SAFARI_SHARE_UNOBSERVED")
        }
        var add:XCUIElement?
        for _ in 0..<3 {
            add=unique([safari.buttons,safari.cells],names:["Add to Home Screen","添加到主屏幕"],seconds:6)
            if add != nil { break }
            let sheets=safari.sheets.allElementsBoundByIndex.filter{$0.exists && $0.isHittable}
            guard sheets.count==1 else { try stop("SHARE_SHEET_UNOBSERVED") }
            sheets[0].swipeUp()
        }
        guard let action=add else {try stop("ADD_TO_HOME_SCREEN_UNOBSERVED")}
        action.tap()
        guard let mode=unique([safari.switches],names:["Open as Web App","作为网页 App 打开","作为网页应用打开"],seconds:15)
        else {try stop("OPEN_AS_WEB_APP_UNOBSERVED")}
        func enabled(_ e:XCUIElement)->Bool {
            let v=String(describing:e.value ?? "").lowercased()
            return ["1","on","true","开启","开"].contains(v)
        }
        if !enabled(mode){mode.tap()}
        guard until(6,{enabled(mode)}) else {try stop("OPEN_AS_WEB_APP_NOT_ENABLED")}
        proof("WEB_APP_MODE_SELECTED")
        try tap([safari.buttons],["Add","添加"],"ADD_CONFIRM_UNOBSERVED")
        // A Home icon alone is not standalone. Additional test binds actual new
        // registered proxy after the runner's official metadata observation.
        try clickHomeIcon()
        proof("HOME_ICON_TAPPED")
    }

    func testStandalonePrime() throws {
        defer { shot("standalone-prime-end") }
        let app=try installedApp(), w=try web(app,"STANDALONE")
        try homeAndNavigation(w); proof("STANDALONE_ACTUAL_CONTEXT")
        try cacheComplete(w);proof("STANDALONE_ACTIVE_CACHE")
        try saveNote(w,installedNote);proof("STANDALONE_NOTE_SAVED")
    }

    private func filePick(_ app: XCUIApplication,_ w: XCUIElement,_ title: String,_ ext: String) throws {
        try nav(w,"收集")
        try tap([w.buttons,w.otherElements],["选择本地文件","Choose File","Choose Files"],"FILE_INPUT_AX_UNOBSERVED")
        if let browse=unique([app.buttons,app.cells,files.buttons,files.cells],names:["Choose File","Choose Files","Browse","浏览","选取文件"],seconds:4){browse.tap()}
        var selected:XCUIElement?
        let labels=[title+"."+ext,title]
        for place in [[],["Browse","浏览"],["On My iPhone","我的 iPhone","在我的 iPhone 上"],["Downloads","下载项"]] {
            if !place.isEmpty, let next=unique([app.buttons,app.cells,files.buttons,files.cells],names:place,seconds:4){next.tap()}
            selected=unique([app.cells,app.buttons,files.cells,files.buttons],names:labels,seconds:5)
            if selected != nil {break}
        }
        guard let file=selected else {try stop("NATIVE_FILES_PICKER_UNOBSERVED")}
        file.tap()
        if let done=unique([app.buttons,files.buttons],names:["Open","Done","打开","完成"],seconds:4){done.tap()}
        try text(w,title+"."+ext,"FILE_CHOSEN_NAME_UNOBSERVED")
        try appButton(w,"保存到手机","FILE_SAVE_UNOBSERVED")
        try text(w,"交接队列","FILE_QUEUE_UNOBSERVED")
        _ = try waitRow(w,title,"FILE_SAVED_ROW_UNOBSERVED")
    }
    private func openFile(_ w:XCUIElement,_ title:String) throws {
        try nav(w,"资料库")
        let entry=try waitRow(w,title,"FILE_LIBRARY_ROW_UNOBSERVED");entry.tap()
        try text(w,title,"FILE_READER_TITLE_UNOBSERVED")
    }
    private func annotate(_ w:XCUIElement,_ marker:String) throws {
        let field=try editable(w,names:["阅读批注","annotation"],placeholder:"写下你对这一处的理解",code:"ANNOTATION_FIELD_UNOBSERVED")
        try type(field,marker,"ANNOTATION_INPUT_UNOBSERVED")
        try appButton(w,"读到这里","BOOKMARK_UNOBSERVED")
        try text(w,"上次读到","BOOKMARK_NOT_SAVED")
    }
    private func verifyAnnotation(_ w:XCUIElement,_ marker:String) throws {
        let field=try editable(w,names:["阅读批注","annotation"],placeholder:"写下你对这一处的理解",code:"READBACK_FIELD_UNOBSERVED")
        guard field.value as? String == marker else { try stop("ANNOTATION_READBACK_MISMATCH") }
    }

    func testStandaloneFilesPrime() throws {
        defer {shot("standalone-files-prime-end")}
        let app=try installedApp(), w=try web(app,"STANDALONE_FILES")
        try filePick(app,w,pdfTitle,"pdf");try filePick(app,w,srtTitle,"srt")
        proof("STANDALONE_NATIVE_FILE_PICKER_AND_SAVE")
        try openFile(w,pdfTitle)
        try appButton(w,"下一处","PDF_NEXT_UNOBSERVED")
        try text(w,"原件 · 第 2 / 2 页","PDF_PAGE_2_RENDER_NOT_OBSERVED")
        try annotate(w,pdfAnnotation);proof("STANDALONE_PDF_PAGE2_MARK")
        try openFile(w,srtTitle)
        try appButton(w,"下一处","SRT_NEXT_UNOBSERVED")
        try text(w,"第 2 / 2 处","SRT_CUE_2_UNOBSERVED")
        try text(w,"00:00:26.500 – 00:00:29.900","SRT_CUE_2_TIME_UNOBSERVED")
        try annotate(w,srtAnnotation);proof("STANDALONE_SRT_CUE2_MARK")
    }

    func testColdNoteReadback() throws {
        defer {shot("standalone-cold-note-end")}
        // The runner independently asserts original server unavailable and same
        // simulator shutdown->boot. This method never truncates that gate.
        let app=try installedApp(), w=try web(app,"COLD_STANDALONE")
        try homeAndNavigation(w);proof("COLD_STANDALONE_REAL_SURFACE")
        try cacheComplete(w);proof("COLD_STANDALONE_ACTIVE_CACHE")
        try nav(w,"资料库")
        _=try waitRow(w,installedNote,"COLD_NOTE_PERSISTENCE_UNOBSERVED")
        proof("COLD_STANDALONE_NOTE_READBACK")
    }

    func testColdFilesReadback() throws {
        defer {shot("standalone-cold-files-end")}
        let app=try installedApp(), w=try web(app,"COLD_FILES")
        try homeAndNavigation(w)
        try appButton(w,"继续阅读","COLD_RESUME_UNOBSERVED")
        try text(w,srtTitle,"COLD_RESUME_WRONG_ORIGINAL")
        try text(w,"第 2 / 2 处","COLD_RESUME_WRONG_CUE")
        try text(w,"00:00:26.500 – 00:00:29.900","COLD_RESUME_WRONG_TIME")
        try verifyAnnotation(w,srtAnnotation);proof("COLD_SRT_CUE2_ANNOTATION_READBACK")
        try openFile(w,pdfTitle);try appButton(w,"下一处","COLD_PDF_NEXT_UNOBSERVED")
        try text(w,"原件 · 第 2 / 2 页","COLD_PDF_PAGE2_NOT_RENDERED")
        try verifyAnnotation(w,pdfAnnotation);proof("COLD_PDF_PAGE2_ANNOTATION_READBACK")
        try homeAndNavigation(w)
        try appButton(w,"继续阅读","COLD_ORIGINAL_MARK_UNOBSERVED")
        try text(w,srtTitle,"ORDINARY_OPEN_CHANGED_EXPLICIT_MARK")
        proof("COLD_MARK_NOT_OVERWRITTEN")
    }
}
