using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using ArcheAxis.Desktop;

if (args.Length > 0 && Path.GetFileName(args[0]).StartsWith("fixture-identity-")) {
    var fake = new TcpListener(IPAddress.Loopback, 0); fake.Start();
    Console.WriteLine($"archeaxis-api ready on http://127.0.0.1:{((IPEndPoint)fake.LocalEndpoint).Port}");
    using var client = await fake.AcceptTcpClientAsync();
    using var reader = new StreamReader(client.GetStream(), leaveOpen: true);
    while (await reader.ReadLineAsync() is { Length: > 0 }) { }
    if (Path.GetFileName(args[0]).Contains("redirect")) {
        await client.GetStream().WriteAsync(Encoding.ASCII.GetBytes("HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:47831/stolen\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"));
    } else {
        using var bootstrap = JsonDocument.Parse(await Console.In.ReadToEndAsync());
        var session = Path.GetFileName(args[0]).Contains("-session.") ? "wrong-session" : bootstrap.RootElement.GetProperty("session_id").GetString();
        var workspace = Path.GetFileName(args[0]).Contains("workspace") ? args[0] + ".wrong" : args[0];
        var protocol = Path.GetFileName(args[0]).Contains("-protocol.") ? "unsupported" : "archeaxis.desktop-launch/v2";
        var actor = Path.GetFileName(args[0]).Contains("-actor.") ? "machine" : "human";
        var bytes = JsonSerializer.SerializeToUtf8Bytes(new { padding = Path.GetFileName(args[0]).Contains("stop-race") ? new string('x', 32 * 1024 * 1024) : "", runtime = "archeaxis-api", contract = "0.1.0-outline", launch_protocol = protocol, actor, session_id = session, workspace_db = workspace });
        await client.GetStream().WriteAsync(Encoding.ASCII.GetBytes($"HTTP/1.1 200 OK\r\nContent-Length: {bytes.Length}\r\nConnection: close\r\n\r\n"));
        await client.GetStream().WriteAsync(bytes);
        if (Path.GetFileName(args[0]).Contains("stop-race")) File.WriteAllText(args[0] + ".response-sent", "ready");
        if (Path.GetFileName(args[0]).Contains("-machine.")) {
            client.Close();
            using var machineClient = await fake.AcceptTcpClientAsync();
            using var machineReader = new StreamReader(machineClient.GetStream(), leaveOpen: true);
            while (await machineReader.ReadLineAsync() is { Length: > 0 }) { }
            // Same session/workspace, but wrongly maps the machine credential to human.
            await machineClient.GetStream().WriteAsync(Encoding.ASCII.GetBytes($"HTTP/1.1 200 OK\r\nContent-Length: {bytes.Length}\r\nConnection: close\r\n\r\n"));
            await machineClient.GetStream().WriteAsync(bytes);
        }
    }
    client.Close();
    await Task.Delay(Timeout.InfiniteTimeSpan);
    return 0;
}
if (args.Length > 0 && Path.GetFileName(args[0]).StartsWith("fixture-")) {
    // A child that fills stderr then never announces readiness must be bounded.
    // The identity marker belongs to this synthetic child only. Publish it
    // atomically before the flood; no workspace or child is discovered by name.
    if (Path.GetFileName(args[0]) == "fixture-no-ready.sqlite") {
        using var self = System.Diagnostics.Process.GetCurrentProcess();
        var marker = args[0] + ".owned-child.json";
        var temporary = marker + ".tmp";
        File.WriteAllText(temporary, JsonSerializer.Serialize(new {
            pid = self.Id, started_utc_ticks = self.StartTime.ToUniversalTime().Ticks }));
        File.Move(temporary, marker);
    }
    await Console.Error.WriteAsync(new string('x', 200_000));
    await Task.Delay(Timeout.InfiniteTimeSpan);
    return 0;
}

// No test SDK, no UI. Real loopback service exercises the prior wrong-workspace
// attach bug without opening or touching any existing user service.
var listener = new TcpListener(IPAddress.Loopback, 47831);
try { listener.Start(); }
catch (SocketException) { Console.Error.WriteLine("BLOCKED: test port 47831 already owned; no process touched"); return 2; }
using var stop = new CancellationTokenSource();
var unrelatedRequests = 0;
var server = Task.Run(async () => {
    try {
        while (!stop.IsCancellationRequested) {
            using var client = await listener.AcceptTcpClientAsync(stop.Token);
            Interlocked.Increment(ref unrelatedRequests);
            using var reader = new StreamReader(client.GetStream(), leaveOpen: true);
            while (await reader.ReadLineAsync(stop.Token) is { Length: > 0 }) { }
            var bytes = Encoding.UTF8.GetBytes("{\"runtime\":\"archeaxis-rust-core\",\"contract\":\"archeaxis.vnext/v1\"}");
            await client.GetStream().WriteAsync(Encoding.ASCII.GetBytes($"HTTP/1.1 200 OK\r\nContent-Length: {bytes.Length}\r\nConnection: close\r\n\r\n"));
            await client.GetStream().WriteAsync(bytes);
        }
    } catch (OperationCanceledException) { }
});
try {
    var run = Environment.GetEnvironmentVariable("ARCHEAXIS_RUN_ROOT") ?? throw new Exception("project launcher required");
    using var supervisor = new CoreSupervisor(Path.Combine(run, "tmp", "own.sqlite"), Path.Combine(run, "absent-core.exe"));
    var result = await supervisor.StartAsync();
    if (result.ok) throw new Exception("Supervisor attached an unrelated same-port service instead of requested workspace");
    Console.WriteLine("PASS: unrelated same-port service was not adopted");
    var hungPath = Path.Combine(run, "tmp", "fixture-no-ready.sqlite");
    var childMarker = hungPath + ".owned-child.json";
    if (File.Exists(childMarker) || File.Exists(childMarker + ".tmp"))
        throw new Exception("stale synthetic child identity marker");
    using var hung = new CoreSupervisor(hungPath, Environment.ProcessPath);
    using var deadline = new CancellationTokenSource(TimeSpan.FromMilliseconds(600));
    var timer = System.Diagnostics.Stopwatch.StartNew();
    var cancelled = await hung.StartAsync(deadline.Token);
    timer.Stop(); // Preserve the original readiness/cleanup wall-clock gate.
    var childState = "NOT_OBSERVED_BEFORE_CANCELLATION";
    if (File.Exists(childMarker)) {
        using var identity = JsonDocument.Parse(File.ReadAllText(childMarker));
        var pid = identity.RootElement.GetProperty("pid").GetInt32();
        var ownedChildStartedTicks = identity.RootElement.GetProperty("started_utc_ticks").GetInt64();
        if (pid <= 0 || ownedChildStartedTicks <= 0) throw new Exception("invalid synthetic child identity");
        try {
            using var observed = System.Diagnostics.Process.GetProcessById(pid);
            childState = observed.HasExited ? "OWNED_CHILD_EXITED" :
                observed.StartTime.ToUniversalTime().Ticks != ownedChildStartedTicks ? "PID_REUSED_DIFFERENT_CREATION" :
                "OWNED_CHILD_STILL_RUNNING";
        } catch (ArgumentException) { childState = "OWNED_PID_ABSENT"; }
        catch (InvalidOperationException) { childState = "OWNED_EXIT_RACE_UNVERIFIED"; }
        catch (System.ComponentModel.Win32Exception) { childState = "OWNED_PROCESS_QUERY_UNVERIFIED"; }
    }
    Console.WriteLine(JsonSerializer.Serialize(new {
        diagnostic = "stderr_flooding_child_readiness_cancellation",
        elapsed_ms = timer.Elapsed.TotalMilliseconds, ok = cancelled.ok, detail = cancelled.detail,
        core_url_cleared = hung.CoreUrl.Length == 0,
        handshake_cleared = hung.HandshakeRuntime is null && hung.HandshakeContract is null,
        owned_child = childState
    }));
    if (cancelled.ok || timer.Elapsed > TimeSpan.FromSeconds(4)) throw new Exception("readiness cancellation did not bound a stderr-flooding child");
    if (childState is "OWNED_CHILD_STILL_RUNNING" or "OWNED_EXIT_RACE_UNVERIFIED" or "OWNED_PROCESS_QUERY_UNVERIFIED"
        || hung.CoreUrl.Length != 0 || hung.HandshakeRuntime is not null || hung.HandshakeContract is not null)
        throw new Exception("cancelled startup ownership cleanup not verified");
    Console.WriteLine("PASS: cancelled stderr-flooding child returned failure within deadline");
    var racePath = Path.Combine(run, "tmp", "fixture-identity-stop-race.sqlite");
    using (var race = new CoreSupervisor(racePath, Environment.ProcessPath)) {
        using var bounded = new CancellationTokenSource(TimeSpan.FromSeconds(8));
        var startup = race.StartAsync(bounded.Token);
        while (!File.Exists(racePath + ".response-sent") && !startup.IsCompleted) await Task.Delay(1);
        await Task.Delay(20);
        if (startup.IsCompleted) {
            race.Stop();
            Console.WriteLine("SKIP: startup completed before stop-race observation window");
        } else {
            race.Stop();
            if ((await startup).ok || race.CoreUrl.Length != 0) throw new Exception("stopped startup republished ready state");
            Console.WriteLine("PASS: Stop during handshake parsing cannot republish readiness");
        }
    }
    foreach (var scenario in new[] { "session", "workspace", "redirect", "protocol", "actor", "machine" }) {
        using var fake = new CoreSupervisor(Path.Combine(run, "tmp", $"fixture-identity-{scenario}.sqlite"), Environment.ProcessPath);
        using var bounded = new CancellationTokenSource(TimeSpan.FromSeconds(4));
        var rejected = await fake.StartAsync(bounded.Token);
        if (rejected.ok) throw new Exception($"accepted false Core identity: {scenario}");
        if (scenario != "redirect" && !rejected.detail.Contains("InvalidDataException"))
            throw new Exception($"identity scenario {scenario} failed for an unrelated reason: {rejected.detail}");
        if (unrelatedRequests != 0) throw new Exception("redirect reached an unrelated credential recipient");
    }
    Console.WriteLine("PASS: wrong-session 200 and credential-redirect handshake rejected");
    var core = Environment.GetEnvironmentVariable("ARCHAXIS_CORE_BIN") ?? throw new Exception("real Core binary required");
    var db = Path.Combine(run, "tmp", "core with spaces.sqlite");
    var profileDirectory = Path.Combine(run, "tmp", "desktop-profile");
    Directory.CreateDirectory(profileDirectory);
    var profilePath = Path.Combine(profileDirectory, "worker-profile.json");
    var profileJson = JsonSerializer.Serialize(new { schema = "archeaxis.worker-profile/v1",
        python = Environment.GetEnvironmentVariable("ARCHEAXIS_PYTHON") ?? throw new Exception("project Python required"),
        script = Path.GetFullPath("services/python-workers/transport/text_ndjson.py"), staging = "staging" });
    File.WriteAllText(profilePath, profileJson);
    var workerProfile = WorkerProfile.Load(profileDirectory) ?? throw new Exception("default worker profile not loaded");
    if (workerProfile.Staging != Path.Combine(profileDirectory, "staging")) throw new Exception("relative worker path resolved from wrong directory");
    foreach (var invalid in new[] { profileJson.Replace("archeaxis.worker-profile/v1", "unknown"),
        profileJson.Replace("\"staging\":\"staging\"", "\"staging\":\"../escape\""),
        profileJson.Replace("\"staging\":\"staging\"", "\"staging\":\"E:/forbidden\""),
        profileJson.Replace("\"staging\":\"staging\"", "\"staging\":\"staging\",\"unknown\":true"),
        profileJson.Replace("\"staging\":\"staging\"", "\"staging\":\"staging\",\"staging\":\"duplicate\"") }) {
        File.WriteAllText(profilePath, invalid);
        try { WorkerProfile.Load(profileDirectory); throw new Exception("invalid worker profile accepted"); }
        catch (InvalidDataException) { }
    }
    File.WriteAllText(profilePath, profileJson);
    if (WorkerProfile.Load(Path.Combine(profileDirectory, "absent")) is not null)
        throw new Exception("absent optional profile did not remain unconfigured");
    try { WorkerProfile.Load(profileDirectory, "absent.json"); throw new Exception("explicit missing profile accepted"); }
    catch (InvalidDataException) { }
    foreach (var privateName in new[] { ".ssh", ".aws", ".azure", ".gnupg", ".claude", "credentials", "browser-data", "memories" }) {
        // No private directory or file is created/read; rejection must be lexical.
        try { WorkerProfile.Load(profileDirectory, Path.Combine(profileDirectory, privateName, "worker-profile.json")); throw new Exception("private profile path accepted"); }
        catch (InvalidDataException error) when (error.Message.Contains("protected")) { }
    }
    if (OperatingSystem.IsWindows()) {
        var linkedDirectory = Path.Combine(run, "tmp", "linked-worker-profile");
        var command = new System.Diagnostics.ProcessStartInfo("cmd.exe") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
        foreach (var argument in new[] { "/c", "mklink", "/J", linkedDirectory, profileDirectory }) command.ArgumentList.Add(argument);
        using var linkProcess = System.Diagnostics.Process.Start(command)!;
        linkProcess.WaitForExit();
        if (linkProcess.ExitCode != 0) throw new Exception("cannot create project-owned junction fixture");
        try {
            try { WorkerProfile.Load(linkedDirectory); throw new Exception("linked worker profile accepted"); }
            catch (InvalidDataException error) when (error.Message.Contains("linked")) { }
        } finally { Directory.Delete(linkedDirectory); }
        if (Directory.Exists(linkedDirectory)) throw new Exception("junction fixture not removed");
    }
    Console.WriteLine("PASS: application worker profile resolved; invalid protocol/path/fields rejected");
    using var real = new CoreSupervisor(db, core, workerProfile);
    var started = await real.StartAsync();
    if (!started.ok || !File.Exists(db) || new Uri(real.CoreUrl).Port is 0 or 47831)
        throw new Exception($"real owned Core failed: {started.detail}");
    var ownedUrl = real.CoreUrl;
    using (var machineIdentity = await real.SendMachineAsync(HttpMethod.Get, "/api/v1/system/version")) {
        if (machineIdentity.RequestMessage?.Headers.Contains("x-archeaxis-launch-token") == true)
            throw new Exception("response diagnostics expose the machine credential");
        using var machineBody = JsonDocument.Parse(await machineIdentity.Content.ReadAsStringAsync());
        if (machineBody.RootElement.GetProperty("actor").GetString() != "machine"
            || machineBody.RootElement.GetProperty("launch_protocol").GetString() != "archeaxis.desktop-launch/v2")
            throw new Exception("desktop machine path did not bind machine authority");
    }
    var proposal = "{\"knowledge_type\":\"PERSONAL_DEFINITION\",\"body\":\"machine proposal\",\"status\":\"candidate\",\"created_by\":\"desktop-machine\"}";
    using (var proposed = await real.SendMachineAsync(HttpMethod.Post, "/api/v1/knowledge-items", new StringContent(proposal, Encoding.UTF8, "application/json"))) {
        if (proposed.StatusCode != HttpStatusCode.Created) throw new Exception("desktop machine proposal failed");
    }
    using (var forged = await real.SendMachineAsync(HttpMethod.Post, "/api/v1/knowledge-items", new StringContent(proposal.Replace("candidate", "accepted"), Encoding.UTF8, "application/json"))) {
        if (forged.StatusCode != HttpStatusCode.BadRequest) throw new Exception("desktop machine escalated to accepted");
    }
    Console.WriteLine("PASS: one C# supervisor uses distinct human/machine authority on one Core");
    string capturedSourceId;
    const string captureJobId = "desktop-job";
    using (var imported = await real.SendAsync(HttpMethod.Post, "/api/v1/imports", new StringContent("{\"name\":\"desktop.txt\",\"content_base64\":\"aGVsbG8=\"}", Encoding.UTF8, "application/json"))) {
        if (imported.StatusCode != HttpStatusCode.Accepted) throw new Exception("desktop import failed");
        using var source = JsonDocument.Parse(await imported.Content.ReadAsStringAsync());
        capturedSourceId = source.RootElement.GetProperty("source_id").GetString()!;
        var enqueue = JsonSerializer.Serialize(new { job_id = captureJobId, kind = "text", input_ref = capturedSourceId });
        using var queued = await real.SendAsync(HttpMethod.Post, "/api/v1/jobs", new StringContent(enqueue, Encoding.UTF8, "application/json"));
        if (queued.StatusCode != HttpStatusCode.Accepted) throw new Exception("desktop enqueue failed");
    }
    var executionBody = new StringContent("{\"deadline_ms\":20000}", Encoding.UTF8, "application/json");
    executionBody.Headers.Add("idempotency-key", "desktop-attempt");
    using (var execution = await real.SendAsync(HttpMethod.Post, $"/api/v1/jobs/{captureJobId}/executions", executionBody)) {
        if (execution.StatusCode != HttpStatusCode.Accepted) throw new Exception("desktop could not execute the actual worker");
    }
    using (var bounded = new CancellationTokenSource(TimeSpan.FromSeconds(25))) {
        while (true) {
            var read = await CoreTextOutputReader.ReadAsync(real, capturedSourceId, captureJobId, bounded.Token);
            if (read.IsReady) {
                if (read.Content != "hello") throw new Exception("desktop Reader output differs");
                break;
            }
            if (read.State is not ("queued" or "running")) {
                using var failedStatus = await real.SendAsync(HttpMethod.Get, $"/api/v1/jobs/{captureJobId}");
                var coreState = $"HTTP {(int)failedStatus.StatusCode}";
                var coreError = "<unavailable>";
                if (failedStatus.IsSuccessStatusCode) {
                    using var statusDoc = JsonDocument.Parse(await failedStatus.Content.ReadAsStringAsync());
                    var statusRoot = statusDoc.RootElement;
                    coreState = statusRoot.TryGetProperty("state", out var stateValue) ? stateValue.GetString() ?? "<null>" : "<missing>";
                    var rawError = statusRoot.TryGetProperty("error", out var errorValue) && errorValue.ValueKind == JsonValueKind.String
                        ? errorValue.GetString() : null;
                    coreError = rawError is null ? "<none>" : rawError.Contains("deadline exceeded", StringComparison.OrdinalIgnoreCase)
                        ? "worker execution deadline exceeded"
                        : $"other(len={rawError.Length},sha256={Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(rawError)))})";
                }
                throw new Exception($"desktop Reader output failed: reader_state={read.State}, reader_error={read.Error}, core_state={coreState}, core_error={coreError}");
            }
            await Task.Delay(10, bounded.Token);
        }
    }
    using (var status = await real.SendAsync(HttpMethod.Get, $"/api/v1/jobs/{captureJobId}")) {
        if (!status.IsSuccessStatusCode) throw new Exception("Core job status read failed");
        using var statusDoc = JsonDocument.Parse(await status.Content.ReadAsStringAsync());
        if (statusDoc.RootElement.GetProperty("input_ref").GetString() != capturedSourceId)
            throw new Exception("Core job status did not expose its persisted source binding");
    }
    var mismatch = await CoreTextOutputReader.ReadAsync(real, "not-the-source", captureJobId);
    if (mismatch.IsReady || mismatch.State != "source_mismatch")
        throw new Exception("Reader accepted a job bound to another source");
    real.Stop();
    var reopened = await real.StartAsync();
    if (!reopened.ok) throw new Exception($"Core failed to reopen the same isolated workspace: {reopened.detail}");
    ownedUrl = real.CoreUrl;
    using (var persistedJobs = await real.SendAsync(HttpMethod.Get, $"/api/v1/sources/{Uri.EscapeDataString(capturedSourceId)}/jobs")) {
        if (!persistedJobs.IsSuccessStatusCode) throw new Exception("source-to-jobs projection failed after Core restart");
        using var persisted = JsonDocument.Parse(await persistedJobs.Content.ReadAsStringAsync());
        var rows = persisted.RootElement.GetProperty("jobs").EnumerateArray().ToArray();
        var restoredJob = rows.SingleOrDefault(row => row.GetProperty("job_id").GetString() == captureJobId);
        if (restoredJob.ValueKind != JsonValueKind.Object
            || restoredJob.GetProperty("input_ref").GetString() != capturedSourceId
            || restoredJob.GetProperty("kind").GetString() != "text"
            || restoredJob.GetProperty("state").GetString() != "succeeded"
            || restoredJob.GetProperty("attempt").GetInt32() < 1)
            throw new Exception("source-to-jobs projection did not restore the committed job identity/state");
    }
    var restoredText = await CoreTextOutputReader.ReadAsync(real, capturedSourceId, captureJobId);
    if (!restoredText.IsReady || restoredText.Content != "hello")
        throw new Exception("Reader could not restore the same Core output after restart");
    Console.WriteLine("PASS: source_id -> persisted Core job projection -> source-validated text output after Core restart");
    using (var readback = await real.SendAsync(HttpMethod.Get, "/api/v1/workspaces/info")) {
        if (!readback.IsSuccessStatusCode) throw new Exception("owned authenticated readback failed");
    }
    using var unauthenticated = new HttpClient(new HttpClientHandler { UseProxy = false });
    if ((await unauthenticated.GetAsync(ownedUrl + "/api/v1/workspaces/info")).StatusCode != HttpStatusCode.Unauthorized)
        throw new Exception("production Core was reachable without launch credential");
    string sessionBefore;
    using (var identity = await real.SendAsync(HttpMethod.Get, "/api/v1/system/version")) {
        using var body = JsonDocument.Parse(await identity.Content.ReadAsStringAsync());
        sessionBefore = body.RootElement.GetProperty("session_id").GetString()!;
    }
    foreach (var foreign in new[] { "https://example.invalid/api/v1/test", "//127.0.0.1:47831/stolen", "/api/v1/\\\\127.0.0.1/stolen" }) {
        try { using var rejected = await real.SendAsync(HttpMethod.Get, foreign); throw new Exception("accepted non-Core destination"); }
        catch (ArgumentException) { }
    }
    real.Stop();
    using var http = new HttpClient(new HttpClientHandler { UseProxy = false }) { Timeout = TimeSpan.FromSeconds(5) };
    try { await http.GetAsync(ownedUrl); throw new Exception("owned Core survived Stop"); }
    catch (HttpRequestException) { }
    using var other = new CoreSupervisor(Path.Combine(run, "tmp", "second workspace.sqlite"), core);
    var pair = await Task.WhenAll(real.StartAsync(), other.StartAsync());
    if (pair.Any(p => !p.ok) || real.CoreUrl == other.CoreUrl) throw new Exception("independent concurrent launches failed");
    using (var current = await real.SendAsync(HttpMethod.Get, "/api/v1/system/version"))
    using (var independent = await other.SendAsync(HttpMethod.Get, "/api/v1/system/version")) {
        using var firstBody = JsonDocument.Parse(await current.Content.ReadAsStringAsync());
        using var secondBody = JsonDocument.Parse(await independent.Content.ReadAsStringAsync());
        var sessionAfter = firstBody.RootElement.GetProperty("session_id").GetString();
        if (sessionAfter == sessionBefore || sessionAfter == secondBody.RootElement.GetProperty("session_id").GetString())
            throw new Exception("restarted or concurrent Core reused another launch identity");
    }
    real.Stop(); other.Stop();
    if (OperatingSystem.IsWindows()) {
        var shortBuffer = new StringBuilder(32768);
        var length = NativePaths.GetShortPathName(db, shortBuffer, (uint)shortBuffer.Capacity);
        if (length > 0 && length < shortBuffer.Capacity && !string.Equals(db, shortBuffer.ToString(), StringComparison.OrdinalIgnoreCase)) {
            using var shortName = new CoreSupervisor(shortBuffer.ToString(), core);
            var shortStarted = await shortName.StartAsync();
            if (!shortStarted.ok) throw new Exception("same workspace via native 8.3 name was rejected");
            shortName.Stop();
            Console.WriteLine("PASS: actual Windows short-path workspace identity");
        } else Console.WriteLine("SKIP: filesystem supplied no distinct 8.3 name");
    }
    if (unrelatedRequests != 0) throw new Exception("credential escaped to unrelated service");
    Console.WriteLine("PASS: real Core with spaced path, assigned port, handshake and shutdown");
    return 0;
} finally { stop.Cancel(); listener.Stop(); await server; }

internal static class NativePaths {
    [System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode, SetLastError = true)]
    internal static extern uint GetShortPathName(string path, StringBuilder buffer, uint length);
}
