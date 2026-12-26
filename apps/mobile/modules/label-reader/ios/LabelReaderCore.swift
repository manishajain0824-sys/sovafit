import CoreGraphics
import Foundation
import ImageIO
import Vision

/**
 * Reads the text of a nutrition label photo with Apple Vision, on the phone: nothing is sent anywhere.
 *
 * The same steps as the reader the label rules were tested with (packages/shared/src/nutrition/label):
 *   1. read the whole photo; with few nutrient words, try it turned and enlarged;
 *   2. straighten by the angle of the nutrient lines, crop the table, and read it again at three text sizes;
 *   3. at the two larger sizes read twice more with models that do see a lone digit in a cell.
 * Every reading ("pass") reports each line and each word with its four corners, in one straightened frame (pixels,
 * y down). No Expo import here, so the same file also runs on a Mac to compare its output with the tested reader.
 */
enum LabelReaderCore {
  struct Line {
    var t: String
    var c: Float
    var q: [CGPoint]
    var w: [(String, [CGPoint])]
  }

  struct Reading {
    var degrees: Double
    var keys: Int
    var turned: Int
    var passes: [[String: Any]]

    var json: [String: Any] { ["deg": degrees, "keys": keys, "turned": turned, "passes": passes] }
  }

  enum ReadError: Error {
    case cannotOpen
  }

  /// Words that mark a nutrient row (English, Portuguese, Turkish, Hindi).
  private static let key = try? NSRegularExpression(
    pattern: "energ|enerj|prote|carb|karb|fat\\b|gordura|ya[gğ]\\b|sod|sód|tuz|sugar|açúcar|[sş]eker|fibr|\\blif\\b|satur|doymu|ऊर्जा|प्रोटीन|वसा",
    options: [.caseInsensitive]
  )

  static func isKey(_ s: String) -> Bool {
    key?.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) != nil
  }

  /// The languages this phone can read, of the ones asked for (an unknown language makes Vision fail).
  static func usable(_ languages: [String], revision: Int = 3) -> [String] {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.revision = revision
    guard let known = try? request.supportedRecognitionLanguages() else { return [] }
    return languages.filter { known.contains($0) }
  }

  /// One Vision reading of an image: lines with their corners and each word's corners, in the image's pixels (y down).
  static func read(_ img: CGImage, _ langs: [String], _ rev: Int = 3) throws -> [Line] {
    let r = VNRecognizeTextRequest()
    r.recognitionLevel = .accurate
    r.revision = rev
    r.recognitionLanguages = langs
    r.usesLanguageCorrection = false
    try VNImageRequestHandler(cgImage: img, orientation: .up).perform([r])
    let W = CGFloat(img.width), H = CGFloat(img.height)
    func pt(_ c: CGPoint) -> CGPoint { CGPoint(x: c.x * W, y: (1 - c.y) * H) }
    return (r.results ?? []).compactMap { ob in
      guard let c = ob.topCandidates(1).first else { return nil }
      var ws: [(String, [CGPoint])] = []
      let s = c.string
      var i = s.startIndex
      while i < s.endIndex {
        while i < s.endIndex, s[i].isWhitespace { i = s.index(after: i) }
        if i >= s.endIndex { break }
        var j = i
        while j < s.endIndex, !s[j].isWhitespace { j = s.index(after: j) }
        if let b = try? c.boundingBox(for: i..<j) {
          ws.append((String(s[i..<j]), [pt(b.topLeft), pt(b.topRight), pt(b.bottomRight), pt(b.bottomLeft)]))
        }
        i = j
      }
      return Line(t: s, c: c.confidence, q: [pt(ob.topLeft), pt(ob.topRight), pt(ob.bottomRight), pt(ob.bottomLeft)], w: ws)
    }
  }

  private static func med(_ v: [CGFloat]) -> CGFloat {
    let s = v.sorted()
    return s.isEmpty ? 0 : s[s.count / 2]
  }

  /// The photo the right way up (applies the camera's rotation tag).
  static func upright(_ src: CGImageSource) -> CGImage? {
    CGImageSourceCreateThumbnailAtIndex(
      src, 0,
      [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: 6000,
      ] as CFDictionary
    )
  }

  private static func canvas(_ w: Int, _ h: Int) -> CGContext? {
    guard let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
    return CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
  }

  /// A copy turned by `q` quarter turns and enlarged `k` times (nil when it would be too large).
  private static func turn(_ i: CGImage, _ q: Int, _ k: CGFloat) -> CGImage? {
    let w = CGFloat(i.width) * k, h = CGFloat(i.height) * k
    if max(w, h) > 7000 { return nil }
    let W = q % 2 == 0 ? w : h, H = q % 2 == 0 ? h : w
    guard let c = canvas(Int(W), Int(H)) else { return nil }
    c.interpolationQuality = .high
    c.translateBy(x: W / 2, y: H / 2)
    c.rotate(by: CGFloat(q) * .pi / 2)
    c.draw(i, in: CGRect(x: -w / 2, y: -h / 2, width: w, height: h))
    return c.makeImage()
  }

  private static func dump(_ ls: [Line], _ f: (CGPoint) -> CGPoint) -> [[String: Any]] {
    func quad(_ q: [CGPoint]) -> [[Double]] {
      q.map { p in
        let r = f(p)
        return [Double(r.x), Double(r.y)]
      }
    }
    return ls.map { l in
      ["t": l.t, "c": l.c, "q": quad(l.q), "w": l.w.map { w in ["t": w.0, "q": quad(w.1)] as [String: Any] }]
    }
  }

  static func read(fileURL: URL, languages langs: [String]) throws -> Reading {
    guard let src = CGImageSourceCreateWithURL(fileURL as CFURL, nil), let img0 = upright(src) else { throw ReadError.cannotOpen }
    var img = img0
    var first = try read(img, langs)
    var turned = 0
    func nk(_ l: [Line]) -> Int { l.filter { isKey($0.t) }.count }
    if nk(first) < 4 {
      // Few nutrient words: maybe the pack is sideways or the label is small. Try turned and enlarged copies.
      for (n, big) in [(1, 1.0), (3, 1.0), (2, 1.0), (0, 2.0), (1, 2.0), (3, 2.0)] as [(Int, Double)] {
        guard nk(first) < 4, let t = turn(img0, n, CGFloat(big)) else { continue }
        let r = try read(t, langs)
        if nk(r) > nk(first) {
          first = r
          img = t
          turned = n
        }
      }
    }
    let W = CGFloat(img.width), H = CGFloat(img.height)
    let keys = first.filter { isKey($0.t) }
    let use = keys.count >= 2 ? keys : first
    var ang = CGFloat(0)
    func length(_ l: Line) -> CGFloat { hypot(l.q[1].x - l.q[0].x, l.q[1].y - l.q[0].y) }
    func slope(_ l: Line) -> CGFloat { atan2(l.q[1].y - l.q[0].y, l.q[1].x - l.q[0].x) }
    if let long = use.max(by: { length($0) < length($1) }) {
      let base = slope(long)
      let ds = use.map { l -> CGFloat in
        var d = slope(l) - base
        while d > .pi { d -= 2 * .pi }
        while d < -.pi { d += 2 * .pi }
        return d
      }
      ang = base + med(ds)
    }
    let ca = cos(-ang), sa = sin(-ang)
    func rot(_ q: CGPoint) -> CGPoint {
      let x = q.x - W / 2, y = q.y - H / 2
      return CGPoint(x: x * ca - y * sa, y: x * sa + y * ca)
    }
    var passes: [[String: Any]] = [["px": 0, "lines": dump(first, rot)]]
    if keys.count >= 2 {
      let ks = keys.flatMap { $0.q.map(rot) }
      let hs = keys.map { hypot($0.q[3].x - $0.q[0].x, $0.q[3].y - $0.q[0].y) }
      let lh = max(4, med(hs))
      var x0 = ks.map(\.x).min() ?? 0, x1 = ks.map(\.x).max() ?? 0, y0 = ks.map(\.y).min() ?? 0, y1 = ks.map(\.y).max() ?? 0
      let kw = x1 - x0
      x0 -= max(3 * lh, 0.3 * kw)
      x1 += max(12 * lh, 1.0 * kw)
      y0 -= 5 * lh
      y1 += 2.5 * lh
      let cs = [CGPoint(x: 0, y: 0), CGPoint(x: W, y: 0), CGPoint(x: W, y: H), CGPoint(x: 0, y: H)].map(rot)
      x0 = max(x0, cs.map(\.x).min() ?? x0)
      x1 = min(x1, cs.map(\.x).max() ?? x1)
      y0 = max(y0, cs.map(\.y).min() ?? y0)
      y1 = min(y1, cs.map(\.y).max() ?? y1)
      for target in [CGFloat(26), 40, 60] {
        var s = target / lh
        s = min(s, 4500 / max(x1 - x0, y1 - y0))
        s = min(s, 5)
        let w = Int((x1 - x0) * s), h = Int((y1 - y0) * s)
        if w < 40 || h < 40 { continue }
        guard let cx = canvas(w, h) else { continue }
        cx.interpolationQuality = .high
        cx.setFillColor(CGColor(gray: 0.6, alpha: 1))
        cx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        // Frame coordinates, y down.
        cx.translateBy(x: 0, y: CGFloat(h))
        cx.scaleBy(x: s, y: -s)
        cx.translateBy(x: -x0, y: -y0)
        cx.rotate(by: -ang)
        cx.translateBy(x: -W / 2, y: H / 2)
        cx.scaleBy(x: 1, y: -1)
        cx.draw(img, in: CGRect(x: 0, y: 0, width: W, height: H))
        guard let crop = cx.makeImage() else { continue }
        func frame(_ p: CGPoint) -> CGPoint { CGPoint(x: p.x / s + x0, y: p.y / s + y0) }
        let ls = try read(crop, langs)
        passes.append(["px": Double(target), "lines": dump(ls, frame)])
        // The normal model skips a lone digit in a cell. The older model (revision 2) and the Chinese model do read
        // it: take names from the normal reading and everything else from these.
        let names = ls.filter { isKey($0.t) }
        if target == 26 { continue }
        for (tag, rev, lg) in [(2.0, 2, ["en-US"]), (3.0, 3, ["zh-Hans"])] {
          var out = names
          for l in try read(crop, lg, rev) {
            let cy = (l.q[0].y + l.q[2].y) / 2
            let same = names.filter { n in
              abs((n.q[0].y + n.q[2].y + n.q[1].y + n.q[3].y) / 4 - (cy + (l.q[1].y + l.q[3].y) / 2) / 2) < 0.6 * (n.q[3].y - n.q[0].y)
                && min(n.q[1].x, l.q[1].x) - max(n.q[0].x, l.q[0].x) > 0
            }
            if let n = same.first {
              for wd in l.w where wd.1[0].x > n.q[1].x - 2 { out.append(Line(t: wd.0, c: l.c, q: wd.1, w: [wd])) }
            } else {
              out.append(l)
            }
          }
          passes.append(["px": Double(target) + tag / 10, "lines": dump(out, frame)])
        }
      }
    }
    return Reading(degrees: Double(ang * 180 / .pi), keys: keys.count, turned: turned, passes: passes)
  }
}
