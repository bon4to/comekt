import SwiftUI
import VisionKit

/// The camera, with a square to aim at the code, the rest dimmed, and a button to close it.
struct ScannerScreen: View {
    let close: () -> Void
    let onScan: (String) -> Void
    private let side: CGFloat = 260

    var body: some View {
        ZStack {
            QRScanner(onScan: onScan)
            Color.black.opacity(0.6)
                .mask {
                    Rectangle().overlay {
                        RoundedRectangle(cornerRadius: 28).frame(width: side, height: side).blendMode(.destinationOut)
                    }
                    .compositingGroup()
                }
                .allowsHitTesting(false)
            RoundedRectangle(cornerRadius: 28).strokeBorder(.white, lineWidth: 3)
                .frame(width: side, height: side)
                .overlay(alignment: .top) {
                    Text("Point the camera at the QR code on your computer")
                        .font(.title2.bold()).multilineTextAlignment(.center)
                        .frame(width: side + 40)
                        .alignmentGuide(.top) { $0[.bottom] + 32 } // above the square
                }
                .allowsHitTesting(false)
        }
        .ignoresSafeArea()
        .overlay(alignment: .topTrailing) {
            Button(action: close) {
                Image(systemName: "xmark").font(.title3.weight(.semibold)).frame(width: 44, height: 44).glassCircle()
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Close")
            .padding(16)
        }
        .foregroundStyle(.white)
        .environment(\.colorScheme, .dark)
    }
}

/// Camera view that reports the first QR code it reads.
struct QRScanner: UIViewControllerRepresentable {
    let onScan: (String) -> Void

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])],
                                                isHighlightingEnabled: true)
        scanner.delegate = context.coordinator
        return scanner
    }

    func updateUIViewController(_ scanner: DataScannerViewController, context: Context) {
        if !scanner.isScanning {
            try? scanner.startScanning()
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator(onScan: onScan) }

    @MainActor
    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let onScan: (String) -> Void
        private var done = false

        init(onScan: @escaping (String) -> Void) { self.onScan = onScan }

        func dataScanner(_ scanner: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem]) {
            for case .barcode(let code) in items {
                guard !done, let text = code.payloadStringValue else { continue }
                done = true // the scanner keeps reporting until the sheet closes
                onScan(text)
            }
        }
    }
}

/// Reads a pairing link like `http://192.168.1.10:8080/#token=abc` into a server URL and a token.
func parsePairingLink(_ link: String) -> (server: String, token: String)? {
    guard var comps = URLComponents(string: link), let scheme = comps.scheme,
          scheme == "http" || scheme == "https", comps.host != nil else { return nil }
    var fragment = URLComponents()
    // the server form-encodes the fragment, so "+" means a space
    fragment.percentEncodedQuery = comps.percentEncodedFragment?.replacingOccurrences(of: "+", with: "%20")
    guard let token = fragment.queryItems?.first(where: { $0.name == "token" })?.value,
          !token.isEmpty else { return nil }
    comps.path = ""
    comps.query = nil
    comps.fragment = nil
    guard let server = comps.string else { return nil }
    return (server, token)
}
