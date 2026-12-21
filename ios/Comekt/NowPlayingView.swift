import CoreImage
import SwiftUI

/// The paired app's one screen: the song playing, and a button that opens the Music app.
struct NowPlayingView: View {
    @EnvironmentObject private var bridge: Bridge
    @Environment(\.openURL) private var openURL
    let edit: () -> Void
    @State private var about = false
    @ScaledMetric(relativeTo: .title2) private var titleSize = 25

    var body: some View {
        let song = bridge.song
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 12) {
                Image("Mark").resizable().scaledToFit().frame(height: 40)
                    .accessibilityLabel("Comekt")
                Spacer()
                Button { about = true } label: {
                    Image(systemName: "info").font(.title3.weight(.semibold)).frame(width: 44, height: 44).glassCircle()
                }
                .buttonStyle(.plain)
                .accessibilityLabel("About")
                .sheet(isPresented: $about) { AboutSheet() }
                Button(action: edit) {
                    Image(systemName: "gearshape.fill").font(.title3).frame(width: 44, height: 44).glassCircle()
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Server")
            }
            // like the Music app, a working connection says nothing, nor does a first try that hasn't failed yet
            VStack(alignment: .leading, spacing: 2) {
                if bridge.running, !bridge.connected, bridge.problem != nil {
                    Text("Server unreachable. Trying to reconnect…").font(.subheadline.weight(.semibold))
                    Text("If the error persists, scan the QR code again.").font(.footnote).foregroundStyle(.white.opacity(0.7))
                } else if !bridge.running, let problem = bridge.problem {
                    Text(problem).font(.subheadline.weight(.semibold))
                }
            }
            .accessibilityElement(children: .combine)
            .frame(maxWidth: .infinity, minHeight: 70, alignment: .leading) // its room stays, so the cover doesn't move
            .animation(.easeInOut, value: bridge.problem)
            VStack(alignment: .leading, spacing: 0) {
                Color.white.opacity(0.08)
                    .aspectRatio(1, contentMode: .fit)
                    .overlay {
                        if let image = song?.artwork {
                            Image(uiImage: image).resizable().scaledToFill()
                        } else {
                            Image(systemName: "music.note").font(.system(size: 64, weight: .light))
                                .foregroundStyle(.white.opacity(0.45))
                        }
                    }
                    .clipShape(.rect(cornerRadius: 14))
                    .shadow(color: .black.opacity(song?.artwork == nil ? 0 : 0.35), radius: 24, y: 16)
                Text(song?.title ?? "Nothing playing").font(.system(size: titleSize, weight: .bold)).lineLimit(1)
                    .padding(.top, 26)
                Text(song.map { [$0.artist, $0.album].filter { !$0.isEmpty }.joined(separator: " — ") }
                     ?? "Start a song in Music or from the web remote.")
                    .font(.title3).foregroundStyle(.white.opacity(0.74)).lineLimit(1)
                    .padding(.top, 2)
            }
            .opacity(bridge.connected ? 1 : 0.4) // what the phone last played, while the remotes can't reach it
            .animation(.easeInOut, value: bridge.connected)
            .accessibilityElement(children: .combine)
            Button { openURL(URL(string: "music://")!) } label: {
                HStack(spacing: 8) {
                    Text(song == nil ? "Open Music" : "Open in Music")
                    Image(systemName: "arrow.up.right")
                }
                .font(.headline)
                .foregroundStyle(Color.brandText)
                .frame(maxWidth: .infinity, minHeight: 50)
                .background(.white, in: .capsule)
                .environment(\.colorScheme, .light) // the darker red, on white
            }
            .buttonStyle(.plain)
            .padding(.top, 22)
            Spacer(minLength: 16)
            Text("Keep open in the background.\nIt plays silent audio so iOS doesn't suspend it.")
                .font(.footnote).foregroundStyle(.white.opacity(0.66))
                .multilineTextAlignment(.center).frame(maxWidth: .infinity)
        }
        .padding(.horizontal, 24)
        .padding(.bottom, 8)
        .foregroundStyle(.white)
        .background {
            // crossfades to the next song's colour
            Backdrop(tint: song?.tint).id(song?.tint)
                .animation(.easeInOut(duration: 0.8), value: song?.tint)
                .ignoresSafeArea()
        }
    }

}

extension View {
    /// A round button's face: Liquid Glass from iOS 26, a dark disc before it.
    @ViewBuilder func glassCircle() -> some View {
        if #available(iOS 26, *) {
            glassEffect(.regular.interactive(), in: .circle)
        } else {
            background(.black.opacity(0.2), in: .circle)
        }
    }
}

/// The Music app's kind of backdrop: the artwork's colour, darkening downwards so white text reads on it.
private struct Backdrop: View {
    let tint: UIColor?

    var body: some View {
        let color = tint ?? UIColor(red: 0.30, green: 0.275, blue: 0.26, alpha: 1) // warm grey, for no artwork
        LinearGradient(colors: [color.shade(0.5), color.shade(0.32), color.shade(0.12)], startPoint: .top, endPoint: .bottom)
    }
}

private extension UIColor {
    /// This colour's hue at a brightness at most `brightness`, which white text reads on.
    func shade(_ brightness: CGFloat) -> Color {
        var h: CGFloat = 0, s: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        getHue(&h, saturation: &s, brightness: &b, alpha: &a)
        return Color(hue: h, saturation: min(s * 1.2, 0.8), brightness: min(b, brightness))
    }
}

extension UIImage {
    /// The image's average colour.
    var averageColor: UIColor? {
        guard let input = CIImage(image: self),
              let output = CIFilter(name: "CIAreaAverage", parameters: [
                  kCIInputImageKey: input, kCIInputExtentKey: CIVector(cgRect: input.extent),
              ])?.outputImage else { return nil }
        var pixel = [UInt8](repeating: 0, count: 4)
        Self.context.render(output, toBitmap: &pixel, rowBytes: 4, bounds: CGRect(x: 0, y: 0, width: 1, height: 1),
                            format: .RGBA8, colorSpace: nil)
        return UIColor(red: CGFloat(pixel[0]) / 255, green: CGFloat(pixel[1]) / 255, blue: CGFloat(pixel[2]) / 255, alpha: 1)
    }

    private static let context = CIContext(options: [.workingColorSpace: NSNull()])
}

extension Color {
    /// The one red, for text, icons and fills alike.
    static let brandText = Color(UIColor { $0.userInterfaceStyle == .dark
        ? UIColor(red: 1, green: 0.42, blue: 0.435, alpha: 1) : UIColor(red: 0.816, green: 0.122, blue: 0.227, alpha: 1) })
    /// Warm greys, not iOS's cool ones.
    static let ground = Color(UIColor { $0.userInterfaceStyle == .dark
        ? UIColor(red: 0.133, green: 0.125, blue: 0.122, alpha: 1) : UIColor(red: 0.953, green: 0.945, blue: 0.933, alpha: 1) })
    static let card = Color(UIColor { $0.userInterfaceStyle == .dark
        ? UIColor(red: 0.165, green: 0.153, blue: 0.145, alpha: 1) : .white })
}
