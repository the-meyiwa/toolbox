// The part of Foundation (and the Darwin C library it re-exports) that
// learners reach for, declared as the macOS 27 SDK declares it: math from C
// (Double), the _DarwinFoundation1 overlay (Float, FloatingPoint-generic) and
// CoreGraphics (CGFloat), so `sin(0)` is ambiguous and `fabs(2)` is not, as in
// swiftc; pow's Decimal overload; String's NSString bridges; CharacterSet;
// String(format:); Date.
export const FOUNDATION = String.raw`
public protocol CVarArg {}
extension Int: CVarArg {}
extension Int8: CVarArg {}
extension Int16: CVarArg {}
extension Int32: CVarArg {}
extension Int64: CVarArg {}
extension UInt: CVarArg {}
extension UInt8: CVarArg {}
extension UInt16: CVarArg {}
extension UInt32: CVarArg {}
extension UInt64: CVarArg {}
extension Double: CVarArg {}
extension Float: CVarArg {}
extension String: CVarArg {}
extension Substring: CVarArg {}
extension Character: CVarArg {}
extension Bool: CVarArg {}

@frozen public struct CGFloat: BinaryFloatingPoint, Hashable, Comparable, CustomStringConvertible, ExpressibleByIntegerLiteral, ExpressibleByFloatLiteral, CVarArg {
  public typealias Stride = CGFloat
  public init()
  public init(_ value: Double)
  public init(_ value: Int)
  public init(integerLiteral value: Int)
  public init(floatLiteral value: Double)
  public var description: String { get }
  public static var pi: CGFloat { get }
  public static func + (lhs: CGFloat, rhs: CGFloat) -> CGFloat
  public static func - (lhs: CGFloat, rhs: CGFloat) -> CGFloat
  public static func * (lhs: CGFloat, rhs: CGFloat) -> CGFloat
  public static func / (lhs: CGFloat, rhs: CGFloat) -> CGFloat
  public static func == (lhs: CGFloat, rhs: CGFloat) -> Bool
  public static func < (lhs: CGFloat, rhs: CGFloat) -> Bool
}
extension Double { public init(_ value: CGFloat) }

@frozen public struct Decimal: Hashable, Comparable, CustomStringConvertible, ExpressibleByIntegerLiteral, ExpressibleByFloatLiteral, SignedNumeric, CVarArg {
  public init()
  public init(_ value: Int)
  public init(_ value: Double)
  public init(integerLiteral value: Int)
  public init(floatLiteral value: Double)
  public init?(string: String)
  public var description: String { get }
  public var isZero: Bool { get }
  public static func + (lhs: Decimal, rhs: Decimal) -> Decimal
  public static func - (lhs: Decimal, rhs: Decimal) -> Decimal
  public static func * (lhs: Decimal, rhs: Decimal) -> Decimal
  public static func / (lhs: Decimal, rhs: Decimal) -> Decimal
  public static func == (lhs: Decimal, rhs: Decimal) -> Bool
  public static func < (lhs: Decimal, rhs: Decimal) -> Bool
}
public func pow(_ x: Decimal, _ y: Int) -> Decimal

// Math: C's Double functions, the Darwin overlay's Float and FloatingPoint-generic ones, CoreGraphics' CGFloat ones.
public func acos(_ x: Double) -> Double
public func acos(_ x: Float) -> Float
public func acos(_ x: CGFloat) -> CGFloat
public func acosh(_ x: Double) -> Double
public func acosh(_ x: Float) -> Float
public func acosh(_ x: CGFloat) -> CGFloat
public func asin(_ x: Double) -> Double
public func asin(_ x: Float) -> Float
public func asin(_ x: CGFloat) -> CGFloat
public func asinh(_ x: Double) -> Double
public func asinh(_ x: Float) -> Float
public func asinh(_ x: CGFloat) -> CGFloat
public func atan(_ x: Double) -> Double
public func atan(_ x: Float) -> Float
public func atan(_ x: CGFloat) -> CGFloat
public func atan2(_ x: Double, _ y: Double) -> Double
public func atan2(_ x: Float, _ y: Float) -> Float
public func atan2(_ x: CGFloat, _ y: CGFloat) -> CGFloat
public func atanh(_ x: Double) -> Double
public func atanh(_ x: Float) -> Float
public func atanh(_ x: CGFloat) -> CGFloat
public func cbrt(_ x: Double) -> Double
public func cbrt(_ x: Float) -> Float
public func cbrt(_ x: CGFloat) -> CGFloat
public func ceil(_ x: Double) -> Double
public func ceil<T: FloatingPoint>(_ x: T) -> T
public func copysign(_ x: Double, _ y: Double) -> Double
public func copysign(_ x: Float, _ y: Float) -> Float
public func copysign(_ x: CGFloat, _ y: CGFloat) -> CGFloat
public func cos(_ x: Double) -> Double
public func cos(_ x: Float) -> Float
public func cos(_ x: CGFloat) -> CGFloat
public func cosh(_ x: Double) -> Double
public func cosh(_ x: Float) -> Float
public func cosh(_ x: CGFloat) -> CGFloat
public func erf(_ x: Double) -> Double
public func erf(_ x: Float) -> Float
public func erf(_ x: CGFloat) -> CGFloat
public func erfc(_ x: Double) -> Double
public func erfc(_ x: Float) -> Float
public func erfc(_ x: CGFloat) -> CGFloat
public func exp(_ x: Double) -> Double
public func exp(_ x: Float) -> Float
public func exp(_ x: CGFloat) -> CGFloat
public func exp2(_ x: Double) -> Double
public func exp2(_ x: Float) -> Float
public func exp2(_ x: CGFloat) -> CGFloat
public func expm1(_ x: Double) -> Double
public func expm1(_ x: Float) -> Float
public func expm1(_ x: CGFloat) -> CGFloat
public func fabs(_ x: Double) -> Double
public func fabs<T: FloatingPoint>(_ x: T) -> T
public func fdim(_ x: Double, _ y: Double) -> Double
public func fdim(_ x: Float, _ y: Float) -> Float
public func fdim(_ x: CGFloat, _ y: CGFloat) -> CGFloat
public func floor(_ x: Double) -> Double
public func floor<T: FloatingPoint>(_ x: T) -> T
public func fmax(_ x: Double, _ y: Double) -> Double
public func fmax(_ x: Float, _ y: Float) -> Float
public func fmax(_ x: CGFloat, _ y: CGFloat) -> CGFloat
public func fmin(_ x: Double, _ y: Double) -> Double
public func fmin(_ x: Float, _ y: Float) -> Float
public func fmin(_ x: CGFloat, _ y: CGFloat) -> CGFloat
public func fmod(_ x: Double, _ y: Double) -> Double
public func fmod<T: FloatingPoint>(_ x: T, _ y: T) -> T
public func hypot(_ x: Double, _ y: Double) -> Double
public func hypot(_ x: Float, _ y: Float) -> Float
public func hypot(_ x: CGFloat, _ y: CGFloat) -> CGFloat
public func lgamma(_ x: Double) -> Double
public func log(_ x: Double) -> Double
public func log(_ x: Float) -> Float
public func log(_ x: CGFloat) -> CGFloat
public func log10(_ x: Double) -> Double
public func log10(_ x: Float) -> Float
public func log10(_ x: CGFloat) -> CGFloat
public func log1p(_ x: Double) -> Double
public func log1p(_ x: Float) -> Float
public func log1p(_ x: CGFloat) -> CGFloat
public func log2(_ x: Double) -> Double
public func log2(_ x: Float) -> Float
public func log2(_ x: CGFloat) -> CGFloat
public func logb(_ x: Double) -> Double
public func logb(_ x: Float) -> Float
public func logb(_ x: CGFloat) -> CGFloat
public func nearbyint(_ x: Double) -> Double
public func nearbyint(_ x: Float) -> Float
public func nearbyint(_ x: CGFloat) -> CGFloat
public func nextafter(_ x: Double, _ y: Double) -> Double
public func nextafter(_ x: Float, _ y: Float) -> Float
public func nextafter(_ x: CGFloat, _ y: CGFloat) -> CGFloat
public func pow(_ x: Double, _ y: Double) -> Double
public func pow(_ x: Float, _ y: Float) -> Float
public func pow(_ x: CGFloat, _ y: CGFloat) -> CGFloat
public func remainder(_ x: Double, _ y: Double) -> Double
public func remainder<T: FloatingPoint>(_ x: T, _ y: T) -> T
public func rint(_ x: Double) -> Double
public func rint(_ x: Float) -> Float
public func rint(_ x: CGFloat) -> CGFloat
public func round(_ x: Double) -> Double
public func round<T: FloatingPoint>(_ x: T) -> T
public func sin(_ x: Double) -> Double
public func sin(_ x: Float) -> Float
public func sin(_ x: CGFloat) -> CGFloat
public func sinh(_ x: Double) -> Double
public func sinh(_ x: Float) -> Float
public func sinh(_ x: CGFloat) -> CGFloat
public func sqrt(_ x: Double) -> Double
public func sqrt<T: FloatingPoint>(_ x: T) -> T
public func tan(_ x: Double) -> Double
public func tan(_ x: Float) -> Float
public func tan(_ x: CGFloat) -> CGFloat
public func tanh(_ x: Double) -> Double
public func tanh(_ x: Float) -> Float
public func tanh(_ x: CGFloat) -> CGFloat
public func tgamma(_ x: Double) -> Double
public func tgamma(_ x: Float) -> Float
public func tgamma(_ x: CGFloat) -> CGFloat
public func trunc(_ x: Double) -> Double
public func trunc<T: FloatingPoint>(_ x: T) -> T
public let M_PI: Double
public let M_E: Double
public let M_SQRT2: Double
public func exit(_ status: Int32) -> Never
public func arc4random() -> UInt32
public func arc4random_uniform(_ upperBound: UInt32) -> UInt32
public func sleep(_ seconds: UInt32) -> UInt32
public func usleep(_ microseconds: UInt32) -> Int32
public typealias TimeInterval = Double

public enum ComparisonResult: Int, Equatable, Hashable { case orderedAscending = -1, orderedSame, orderedDescending }
public struct NSString {
  public struct CompareOptions: OptionSet, Sendable {
    public let rawValue: UInt
    public init(rawValue: UInt)
    public static var caseInsensitive: NSString.CompareOptions { get }
    public static var literal: NSString.CompareOptions { get }
    public static var backwards: NSString.CompareOptions { get }
    public static var anchored: NSString.CompareOptions { get }
    public static var numeric: NSString.CompareOptions { get }
    public static var diacriticInsensitive: NSString.CompareOptions { get }
    public static var widthInsensitive: NSString.CompareOptions { get }
    public static var forcedOrdering: NSString.CompareOptions { get }
    public static var regularExpression: NSString.CompareOptions { get }
  }
}
extension String { public typealias CompareOptions = NSString.CompareOptions }

public struct CharacterSet: Equatable, Hashable {
  public init()
  public init(charactersIn string: String)
  public static var whitespaces: CharacterSet { get }
  public static var whitespacesAndNewlines: CharacterSet { get }
  public static var newlines: CharacterSet { get }
  public static var decimalDigits: CharacterSet { get }
  public static var letters: CharacterSet { get }
  public static var lowercaseLetters: CharacterSet { get }
  public static var uppercaseLetters: CharacterSet { get }
  public static var alphanumerics: CharacterSet { get }
  public static var punctuationCharacters: CharacterSet { get }
  public static var symbols: CharacterSet { get }
  public static var capitalizedLetters: CharacterSet { get }
  public var inverted: CharacterSet { get }
  public func contains(_ member: Unicode.Scalar) -> Bool
  public func union(_ other: CharacterSet) -> CharacterSet
  public mutating func insert(charactersIn string: String)
}

extension String {
  public init(format: String, _ arguments: CVarArg...)
  public init(contentsOfFile path: String) throws
}
extension StringProtocol {
  public func components<T: StringProtocol>(separatedBy separator: T) -> [String]
  public func components(separatedBy separator: CharacterSet) -> [String]
  public func replacingOccurrences<Target: StringProtocol, Replacement: StringProtocol>(of target: Target, with replacement: Replacement, options: String.CompareOptions = [], range searchRange: Range<String.Index>? = nil) -> String
  public func compare<T: StringProtocol>(_ aString: T, options mask: String.CompareOptions = [], range: Range<String.Index>? = nil) -> ComparisonResult
  public func trimmingCharacters(in set: CharacterSet) -> String
  public var capitalized: String { get }
  public var localizedCapitalized: String { get }
  public var localizedUppercase: String { get }
  public var localizedLowercase: String { get }
  public func range<T: StringProtocol>(of aString: T) -> Range<String.Index>?
  public func caseInsensitiveCompare<T: StringProtocol>(_ aString: T) -> ComparisonResult
  public func localizedCaseInsensitiveContains<T: StringProtocol>(_ other: T) -> Bool
  public func localizedStandardContains<T: StringProtocol>(_ other: T) -> Bool
  public func padding<T: StringProtocol>(toLength newLength: Int, withPad padString: T, startingAt padIndex: Int) -> String
  public func appending<T: StringProtocol>(_ aString: T) -> String
}

public struct Date: Comparable, Hashable, CustomStringConvertible {
  public init()
  public init(timeIntervalSince1970: TimeInterval)
  public static var now: Date { get }
  public var timeIntervalSince1970: TimeInterval { get }
  public var timeIntervalSinceNow: TimeInterval { get }
  public func timeIntervalSince(_ date: Date) -> TimeInterval
  public func addingTimeInterval(_ timeInterval: TimeInterval) -> Date
  public var description: String { get }
  public static func == (lhs: Date, rhs: Date) -> Bool
  public static func < (lhs: Date, rhs: Date) -> Bool
}
`;

/** Modules a program may import here: the standard library and Foundation with its C layer. */
export const KNOWN_MODULES = new Set(['Swift', 'Foundation', 'Darwin', 'Glibc', 'Dispatch', 'CoreGraphics', 'CoreFoundation']);
export const FOUNDATION_MODULES = new Set(['Foundation', 'Darwin', 'Glibc', 'CoreGraphics', 'CoreFoundation']);
