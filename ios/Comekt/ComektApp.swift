import AVFoundation
import SwiftUI
import VisionKit

@main
struct ComektApp: App {
    @StateObject private var bridge = Bridge()

    var body: some Scene {
        WindowGroup {
            ContentView().environmentObject(bridge)
        }
    }
}

struct ContentView: View {
    @EnvironmentObject private var bridge: Bridge
    @Environment(\.scenePhase) private var phase
    @AppStorage("serverURL") private var serverURL = ""
    @AppStorage("token") private var token = ""
    @State private var editing = false

    private var paired: Bool { !serverURL.isEmpty && !token.isEmpty }

    var body: some View {
        Group {
            if paired {
                NowPlayingView { editing = true }
            } else {
                PairView(edit: { editing = true }, pair: pair)
            }
        }
        .sheet(isPresented: $editing) { ServerSheet(pair: pair) }
        .tint(.brandText)
        .preferredColorScheme(paired ? .dark : nil) // the Now Playing screen is always dark, as the Music app's is
        .onAppear {
            // reconnect after the app is relaunched
            if paired, !bridge.running {
                bridge.start(server: serverURL, token: token)
            }
        }
        .onChange(of: phase, initial: true) {
            // the Music app may have changed songs while this app was suspended
            if phase == .active { bridge.sendState() }
        }
    }

    private func pair(_ link: String) {
        guard let pairing = parsePairingLink(link) else {
            bridge.problem = "That QR code is not a Comekt pairing code"
            return
        }
        serverURL = pairing.server
        token = pairing.token
        bridge.stop()
        bridge.start(server: serverURL, token: token)
    }
}

/// The first run: pair with a server by its QR code, or by typing its address and token.
struct PairView: View {
    @EnvironmentObject private var bridge: Bridge
    let edit: () -> Void
    let pair: (String) -> Void

    var body: some View {
        VStack(spacing: 0) {
            Spacer()
            Image("Mark").resizable().scaledToFit().frame(height: 88)
                .accessibilityHidden(true)
            Text("Pair with your server").font(.title.bold())
                .padding(.top, 24)
            Text("Scan the code your computer prints when it starts, or the one under Pair a device in the web remote.")
                .foregroundStyle(.secondary)
                .padding(.top, 12)
            if let problem = bridge.problem {
                Text(problem).font(.footnote).foregroundStyle(Color.brandText)
                    .padding(.top, 12)
            }
            Spacer()
            if DataScannerViewController.isSupported {
                ScanButton(onScan: pair) {
                    Label("Scan QR code", systemImage: "qrcode.viewfinder").font(.headline)
                        .frame(maxWidth: .infinity, minHeight: 36)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
            }
            Button("Enter address and token", action: edit)
                .fontWeight(.medium)
                .frame(minHeight: 44)
                .padding(.top, 8)
        }
        .multilineTextAlignment(.center)
        .padding(.horizontal, 24)
        .padding(.bottom, 8)
        .background(Color.ground.ignoresSafeArea())
    }
}

/// The server's address and token, a new pairing, and the connection itself.
struct ServerSheet: View {
    @EnvironmentObject private var bridge: Bridge
    @Environment(\.dismiss) private var dismiss
    @AppStorage("serverURL") private var serverURL = ""
    @AppStorage("token") private var token = ""
    @State private var address = ""
    @State private var secret = ""
    @State private var confirming = false
    let pair: (String) -> Void

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    LabeledContent("Address") {
                        TextField("http://192.168.1.10:8080", text: $address)
                            .keyboardType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                    }
                    .opacity(bridge.connected ? 0.4 : 1)
                    LabeledContent("Token") {
                        SecureField("Token", text: $secret)
                    }
                    .opacity(bridge.connected ? 0.4 : 1)
                } header: {
                    Text("Server")
                } footer: {
                    if bridge.connected {
                        Text("Disconnect to pair with another server.")
                    } else if let problem = bridge.problem {
                        Text(problem)
                    }
                }
                .disabled(bridge.connected)
                .listRowBackground(Color.card)
                if DataScannerViewController.isSupported {
                    Section {
                        ScanButton(replacing: !serverURL.isEmpty, onScan: { link in
                            pair(link)
                            dismiss()
                        }) {
                            Label("Scan QR code", systemImage: "qrcode.viewfinder")
                        }
                    } footer: {
                        Text("Scan the code your computer prints when it starts, or the one under Pair a device in the web remote.")
                    }
                    .listRowBackground(Color.card)
                }
                Section {
                    if bridge.running {
                        Button("Disconnect") { confirming = true }
                    } else {
                        Button("Connect", action: apply)
                    }
                } footer: {
                    Text("Keep Comekt open in the background. It plays silent audio so iOS doesn't suspend it.")
                }
                .listRowBackground(Color.card)
            }
            .scrollContentBackground(.hidden)
            .background(Color.ground)
            .navigationTitle("Server")
            .navigationBarTitleDisplayMode(.inline)
            .background {
                // on its own view, so the alert's Cancel takes the plain colour rather than the red tint
                Color.clear.alert("Disconnect from this server?", isPresented: $confirming) {
                    Button("Disconnect", role: .destructive, action: disconnect)
                } message: {
                    Text("This clears its address and token. To connect again, pair with it again.")
                }
                .tint(.primary)
            }
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") {
                        if address != serverURL || secret != token { apply() }
                        dismiss()
                    }
                    .tint(.primary)
                }
            }
        }
        .tint(.brandText)
        .onAppear {
            address = serverURL
            secret = token
        }
    }

    /// Forgets the server, which brings back the pairing screen.
    private func disconnect() {
        bridge.stop()
        serverURL = ""
        token = ""
        dismiss()
    }

    /// Saves the fields and connects with them; empty fields go back to pairing.
    private func apply() {
        serverURL = address.trimmingCharacters(in: .whitespaces)
        token = secret
        bridge.stop()
        if !serverURL.isEmpty, !token.isEmpty {
            bridge.start(server: serverURL, token: token)
        }
    }
}

/// A button that asks for the camera, then scans a pairing QR code.
struct ScanButton<Content: View>: View {
    @EnvironmentObject private var bridge: Bridge
    var replacing = false // a server is paired: ask first, as a new code replaces it
    let onScan: (String) -> Void
    @ViewBuilder let label: Content
    @State private var scanning = false
    @State private var asking = false

    var body: some View {
        Button { if replacing { asking = true } else { scan() } } label: { label }
            .background {
                // on its own view, so the alert's Cancel takes the plain colour rather than the red tint
                Color.clear.alert("Scan a new code?", isPresented: $asking) {
                    Button("Scan", role: .destructive, action: scan) // it replaces the pairing
                    Button("Cancel", role: .cancel) {}
                } message: {
                    Text("A new code replaces this server's address and token.")
                }
                .tint(.primary)
            }
            .sheet(isPresented: $scanning) {
                ScannerScreen(close: { scanning = false }) { link in
                    scanning = false
                    onScan(link)
                }
            }
    }

    private func scan() {
        AVCaptureDevice.requestAccess(for: .video) { granted in
            Task { @MainActor in
                if granted {
                    scanning = true
                } else {
                    bridge.problem = "Allow camera access in Settings to scan"
                }
            }
        }
    }
}
