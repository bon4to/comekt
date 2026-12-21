import SwiftUI

/// Who made Comekt, and how to support it.
struct AboutSheet: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    VStack(spacing: 4) {
                        Image("Mark").resizable().scaledToFit().frame(height: 64)
                            .accessibilityHidden(true)
                        Text("Comekt").font(.title.bold())
                            .padding(.top, 12)
                        Text("Version \(version)").font(.subheadline).foregroundStyle(.secondary)
                        Text("A remote for the Music app on your iPhone, from any browser.")
                            .font(.subheadline).foregroundStyle(.secondary).multilineTextAlignment(.center)
                            .padding(.top, 8)
                    }
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
                }
                Section {
                    row("Buy Me a Coffee", "cup.and.saucer.fill").badge("Soon")
                    Link(destination: URL(string: "https://github.com/bon4to/comekt")!) {
                        row("Star on GitHub", "star.fill")
                    }
                } header: {
                    Text("Support")
                } footer: {
                    Text("Comekt is free and open source. A coffee or a star keeps it going.")
                }
                .listRowBackground(Color.card)
                Section {
                    Link(destination: URL(string: "https://github.com/bon4to")!) {
                        row("bon4to", "person.fill")
                    }
                } header: {
                    Text("Made by")
                } footer: {
                    Text("Open source under the MIT License. Not affiliated with Apple. Apple Music is a trademark of Apple Inc.")
                }
                .listRowBackground(Color.card)
            }
            .scrollContentBackground(.hidden)
            .background(Color.ground)
            .navigationTitle("About")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }.tint(.primary)
                }
            }
        }
        .tint(.brandText)
    }

    /// "0.1.0 (1)": the version and build, from Info.plist.
    private var version: String {
        let info = Bundle.main.infoDictionary
        return "\(info?["CFBundleShortVersionString"] as? String ?? "") (\(info?["CFBundleVersion"] as? String ?? ""))"
    }

    /// A row as in Settings: a red icon, the title in the text colour.
    private func row(_ title: String, _ symbol: String) -> some View {
        Label {
            Text(title).foregroundStyle(.primary)
        } icon: {
            Image(systemName: symbol).foregroundStyle(Color.brandText)
        }
    }
}
