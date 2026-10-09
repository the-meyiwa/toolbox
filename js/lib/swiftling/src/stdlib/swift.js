// The Swift standard library as the checker sees it: real signatures (from
// Swift 6.4's Swift.swiftinterface), organised the way Swift organises them —
// protocols, their extensions, then the concrete types. The runtime supplies
// each declaration's behaviour under the same full name.
export const SWIFT = String.raw`
public protocol Sendable {}
public protocol Equatable { static func == (lhs: Self, rhs: Self) -> Bool }
extension Equatable { public static func != (lhs: Self, rhs: Self) -> Bool }
public protocol Hashable: Equatable { var hashValue: Int { get }; func hash(into hasher: inout Hasher) }
public struct Hasher { public init(); public mutating func combine<H: Hashable>(_ value: H); public func finalize() -> Int }
public protocol Comparable: Equatable {
  static func < (lhs: Self, rhs: Self) -> Bool
  static func <= (lhs: Self, rhs: Self) -> Bool
  static func >= (lhs: Self, rhs: Self) -> Bool
  static func > (lhs: Self, rhs: Self) -> Bool
}
extension Comparable {
  public static func > (lhs: Self, rhs: Self) -> Bool
  public static func <= (lhs: Self, rhs: Self) -> Bool
  public static func >= (lhs: Self, rhs: Self) -> Bool
}
public protocol CustomStringConvertible { var description: String { get } }
public protocol CustomDebugStringConvertible { var debugDescription: String { get } }
public protocol LosslessStringConvertible: CustomStringConvertible { init?(_ description: String) }
public protocol TextOutputStream { mutating func write(_ string: String) }
public protocol Error: Sendable {}
public protocol Identifiable { associatedtype ID: Hashable; var id: ID { get } }
public protocol CaseIterable { static var allCases: [Self] { get } }
public protocol RawRepresentable { associatedtype RawValue; init?(rawValue: RawValue); var rawValue: RawValue { get } }
public protocol Encodable {}
public protocol Decodable {}
public typealias Codable = Decodable & Encodable
public enum Never: Error, Equatable, Hashable, Comparable {}

public protocol ExpressibleByNilLiteral { init(nilLiteral: ()) }
public protocol ExpressibleByIntegerLiteral { init(integerLiteral value: Int) }
public protocol ExpressibleByFloatLiteral { init(floatLiteral value: Double) }
public protocol ExpressibleByBooleanLiteral { init(booleanLiteral value: Bool) }
public protocol ExpressibleByUnicodeScalarLiteral { init(unicodeScalarLiteral value: String) }
public protocol ExpressibleByExtendedGraphemeClusterLiteral: ExpressibleByUnicodeScalarLiteral { init(extendedGraphemeClusterLiteral value: String) }
public protocol ExpressibleByStringLiteral: ExpressibleByExtendedGraphemeClusterLiteral { init(stringLiteral value: String) }
public protocol ExpressibleByStringInterpolation: ExpressibleByStringLiteral {}
public protocol ExpressibleByArrayLiteral { associatedtype ArrayLiteralElement; init(arrayLiteral elements: ArrayLiteralElement...) }
public protocol ExpressibleByDictionaryLiteral { associatedtype Key; associatedtype Value }

public protocol AdditiveArithmetic: Equatable {
  static var zero: Self { get }
  static func + (lhs: Self, rhs: Self) -> Self
  static func += (lhs: inout Self, rhs: Self)
  static func - (lhs: Self, rhs: Self) -> Self
  static func -= (lhs: inout Self, rhs: Self)
}
public protocol Numeric: AdditiveArithmetic, ExpressibleByIntegerLiteral {
  static func * (lhs: Self, rhs: Self) -> Self
  static func *= (lhs: inout Self, rhs: Self)
}
public protocol SignedNumeric: Numeric { static prefix func - (operand: Self) -> Self; mutating func negate() }
public protocol Strideable: Comparable { associatedtype Stride: SignedNumeric, Comparable; func distance(to other: Self) -> Stride; func advanced(by n: Stride) -> Self }
public protocol BinaryInteger: Hashable, Numeric, Strideable, CustomStringConvertible {
  static func / (lhs: Self, rhs: Self) -> Self
  static func /= (lhs: inout Self, rhs: Self)
  static func % (lhs: Self, rhs: Self) -> Self
  static func %= (lhs: inout Self, rhs: Self)
  static func & (lhs: Self, rhs: Self) -> Self
  static func | (lhs: Self, rhs: Self) -> Self
  static func ^ (lhs: Self, rhs: Self) -> Self
  static prefix func ~ (x: Self) -> Self
  static func << <RHS: BinaryInteger>(lhs: Self, rhs: RHS) -> Self
  static func >> <RHS: BinaryInteger>(lhs: Self, rhs: RHS) -> Self
  static func &= (lhs: inout Self, rhs: Self)
  static func |= (lhs: inout Self, rhs: Self)
  static func ^= (lhs: inout Self, rhs: Self)
  static func <<= (lhs: inout Self, rhs: Self)
  static func >>= (lhs: inout Self, rhs: Self)
  func isMultiple(of other: Self) -> Bool
  func quotientAndRemainder(dividingBy rhs: Self) -> (quotient: Self, remainder: Self)
  func signum() -> Self
  var trailingZeroBitCount: Int { get }
  var bitWidth: Int { get }
  init<T: BinaryInteger>(_ source: T)
  init<T: BinaryFloatingPoint>(_ source: T)
  init?<T: BinaryInteger>(exactly source: T)
  init<T: BinaryInteger>(truncatingIfNeeded source: T)
  init<T: BinaryInteger>(clamping source: T)
}
public protocol SignedInteger: BinaryInteger, SignedNumeric {}
public protocol UnsignedInteger: BinaryInteger {}
public protocol FixedWidthInteger: BinaryInteger, LosslessStringConvertible {
  static var max: Self { get }
  static var min: Self { get }
  static func &+ (lhs: Self, rhs: Self) -> Self
  static func &- (lhs: Self, rhs: Self) -> Self
  static func &* (lhs: Self, rhs: Self) -> Self
  static func &+= (lhs: inout Self, rhs: Self)
  static func &-= (lhs: inout Self, rhs: Self)
  static func &*= (lhs: inout Self, rhs: Self)
  func addingReportingOverflow(_ rhs: Self) -> (partialValue: Self, overflow: Bool)
  func multipliedReportingOverflow(by rhs: Self) -> (partialValue: Self, overflow: Bool)
  var nonzeroBitCount: Int { get }
  var leadingZeroBitCount: Int { get }
  var byteSwapped: Self { get }
  static func random(in range: Range<Self>) -> Self
  static func random(in range: ClosedRange<Self>) -> Self
  init?(_ text: String, radix: Int)
}
extension FixedWidthInteger {
  public init?<S: StringProtocol>(_ text: S, radix: Int = 10)
}
public protocol FloatingPoint: SignedNumeric, Strideable, Hashable {
  static func / (lhs: Self, rhs: Self) -> Self
  static func /= (lhs: inout Self, rhs: Self)
  static var pi: Self { get }
  static var infinity: Self { get }
  static var nan: Self { get }
  static var greatestFiniteMagnitude: Self { get }
  static var leastNonzeroMagnitude: Self { get }
  static var ulpOfOne: Self { get }
  var isNaN: Bool { get }
  var isInfinite: Bool { get }
  var isFinite: Bool { get }
  var isZero: Bool { get }
  var sign: FloatingPointSign { get }
  var magnitude: Self { get }
  var ulp: Self { get }
  func squareRoot() -> Self
  func rounded() -> Self
  func rounded(_ rule: FloatingPointRoundingRule) -> Self
  mutating func round()
  mutating func round(_ rule: FloatingPointRoundingRule)
  func truncatingRemainder(dividingBy other: Self) -> Self
  func remainder(dividingBy other: Self) -> Self
  mutating func formSquareRoot()
  static func minimum(_ x: Self, _ y: Self) -> Self
  static func maximum(_ x: Self, _ y: Self) -> Self
  init(_ value: Int)
  init<Source: BinaryInteger>(_ value: Source)
}
public protocol BinaryFloatingPoint: FloatingPoint, ExpressibleByFloatLiteral {
  static func random(in range: Range<Self>) -> Self
  static func random(in range: ClosedRange<Self>) -> Self
  init<Source: BinaryFloatingPoint>(_ value: Source)
}
public enum FloatingPointSign: Equatable, Hashable { case plus; case minus }
public enum FloatingPointRoundingRule: Equatable, Hashable { case toNearestOrAwayFromZero; case toNearestOrEven; case up; case down; case towardZero; case awayFromZero }

public protocol IteratorProtocol { associatedtype Element; mutating func next() -> Element? }
public struct IndexingIterator<Elements: Collection>: IteratorProtocol, Sequence {
  public typealias Element = Elements.Element
  public mutating func next() -> Elements.Element?
}
public protocol Sequence {
  associatedtype Element
  associatedtype Iterator: IteratorProtocol
  func makeIterator() -> Iterator
  var underestimatedCount: Int { get }
}
extension Sequence {
  public var underestimatedCount: Int { get }
  public func map<T, E: Error>(_ transform: (Element) throws(E) -> T) throws(E) -> [T]
  public func filter<E: Error>(_ isIncluded: (Element) throws(E) -> Bool) throws(E) -> [Element]
  public func compactMap<ElementOfResult>(_ transform: (Element) throws -> ElementOfResult?) rethrows -> [ElementOfResult]
  public func flatMap<SegmentOfResult: Sequence>(_ transform: (Element) throws -> SegmentOfResult) rethrows -> [SegmentOfResult.Element]
  public func reduce<Result>(_ initialResult: Result, _ nextPartialResult: (Result, Element) throws -> Result) rethrows -> Result
  public func reduce<Result>(into initialResult: Result, _ updateAccumulatingResult: (inout Result, Element) throws -> ()) rethrows -> Result
  public func forEach(_ body: (Element) throws -> Void) rethrows
  public func first(where predicate: (Element) throws -> Bool) rethrows -> Element?
  public func contains(where predicate: (Element) throws -> Bool) rethrows -> Bool
  public func allSatisfy(_ predicate: (Element) throws -> Bool) rethrows -> Bool
  public func min(by areInIncreasingOrder: (Element, Element) throws -> Bool) rethrows -> Element?
  public func max(by areInIncreasingOrder: (Element, Element) throws -> Bool) rethrows -> Element?
  public func sorted(by areInIncreasingOrder: (Element, Element) throws -> Bool) rethrows -> [Element]
  public func enumerated() -> EnumeratedSequence<Self>
  public func reversed() -> [Element]
  public func shuffled() -> [Element]
  public func dropFirst(_ k: Int = 1) -> [Element]
  public func dropLast(_ k: Int = 1) -> [Element]
  public func prefix(_ maxLength: Int) -> [Element]
  public func suffix(_ maxLength: Int) -> [Element]
  public func prefix(while predicate: (Element) throws -> Bool) rethrows -> [Element]
  public func drop(while predicate: (Element) throws -> Bool) rethrows -> [Element]
  public func split(maxSplits: Int = Int.max, omittingEmptySubsequences: Bool = true, whereSeparator isSeparator: (Element) throws -> Bool) rethrows -> [[Element]]
  public func elementsEqual<OtherSequence: Sequence>(_ other: OtherSequence) -> Bool where OtherSequence.Element == Element
  public func count<E: Error>(where predicate: (Element) throws(E) -> Bool) throws(E) -> Int
  public var lazy: LazySequence<Self> { get }
}
public protocol LazySequenceProtocol: Sequence {}
extension LazySequenceProtocol {
  public func map<U>(_ transform: @escaping (Element) -> U) -> LazyMapSequence<Self, U>
  public func filter(_ isIncluded: @escaping (Element) -> Bool) -> LazyFilterSequence<Self>
  public func compactMap<U>(_ transform: @escaping (Element) -> U?) -> LazyMapSequence<LazyFilterSequence<LazyMapSequence<Self, U?>>, U>
  public var lazy: Self { get }
}
public struct LazySequence<Base: Sequence>: LazySequenceProtocol {
  public typealias Element = Base.Element
  public typealias Iterator = Base.Iterator
  public func makeIterator() -> Base.Iterator
}
public struct LazyMapSequence<Base: Sequence, Element>: LazySequenceProtocol {
  public struct Iterator: IteratorProtocol { public mutating func next() -> Element? }
  public func makeIterator() -> LazyMapSequence<Base, Element>.Iterator
}
public struct LazyFilterSequence<Base: Sequence>: LazySequenceProtocol {
  public typealias Element = Base.Element
  public struct Iterator: IteratorProtocol { public mutating func next() -> Base.Element? }
  public func makeIterator() -> LazyFilterSequence<Base>.Iterator
}
extension Sequence where Element: Equatable {
  public func contains(_ element: Element) -> Bool
  public func split(separator: Element, maxSplits: Int = Int.max, omittingEmptySubsequences: Bool = true) -> [[Element]]
  public func starts<PossiblePrefix: Sequence>(with possiblePrefix: PossiblePrefix) -> Bool where PossiblePrefix.Element == Element
}
extension Sequence where Element: Comparable {
  public func min() -> Element?
  public func max() -> Element?
  public func sorted() -> [Element]
  public func lexicographicallyPrecedes<OtherSequence: Sequence>(_ other: OtherSequence) -> Bool where OtherSequence.Element == Element
}
extension Sequence where Element: Sequence {
  public func joined() -> [Element.Element]
}
extension Sequence where Element == String {
  public func joined(separator: String = "") -> String
}
extension Sequence where Element: StringProtocol {
  public func joined(separator: String = "") -> String
}
extension Sequence where Element == Character {
  public func joined(separator: String = "") -> String
}
public protocol Collection: Sequence {
  associatedtype Index: Comparable
  associatedtype SubSequence
  var startIndex: Index { get }
  var endIndex: Index { get }
  subscript(position: Index) -> Element { get }
  func index(after i: Index) -> Index
}
extension Collection {
  public func map<T, E: Error>(_ transform: (Element) throws(E) -> T) throws(E) -> [T]
  public var isEmpty: Bool { get }
  public var count: Int { get }
  public var first: Element? { get }
  public var indices: Range<Index> { get }
  public func index(_ i: Index, offsetBy distance: Int) -> Index
  public func index(_ i: Index, offsetBy distance: Int, limitedBy limit: Index) -> Index?
  public func distance(from start: Index, to end: Index) -> Int
  public func firstIndex(where predicate: (Element) throws -> Bool) rethrows -> Index?
  public func randomElement() -> Element?
  public func formIndex(after i: inout Index)
  public func prefix(upTo end: Index) -> SubSequence
  public func prefix(through position: Index) -> SubSequence
  public func suffix(from start: Index) -> SubSequence
}
extension Collection where Element: Equatable {
  public func firstIndex(of element: Element) -> Index?
}
public protocol BidirectionalCollection: Collection { func index(before i: Index) -> Index }
extension BidirectionalCollection {
  public var last: Element? { get }
  public func last(where predicate: (Element) throws -> Bool) rethrows -> Element?
  public func lastIndex(where predicate: (Element) throws -> Bool) rethrows -> Index?
}
extension BidirectionalCollection where Element: Equatable {
  public func lastIndex(of element: Element) -> Index?
}
public protocol RandomAccessCollection: BidirectionalCollection {}
public protocol MutableCollection: Collection {}
extension MutableCollection {
  public mutating func swapAt(_ i: Index, _ j: Index)
  public mutating func sort(by areInIncreasingOrder: (Element, Element) throws -> Bool) rethrows
  public mutating func reverse()
  public mutating func shuffle()
  public mutating func partition(by belongsInSecondPartition: (Element) throws -> Bool) rethrows -> Index
}
extension Sequence where Self: IteratorProtocol {
  public func makeIterator() -> Self
}
@frozen public struct AnyIterator<Element>: IteratorProtocol, Sequence {
  public typealias Iterator = AnyIterator<Element>
  public init<I: IteratorProtocol>(_ base: I) where Element == I.Element
  public init(_ body: @escaping () -> Element?)
  public func next() -> Element?
}
public func == (t0: Any.Type?, t1: Any.Type?) -> Bool
public func != (t0: Any.Type?, t1: Any.Type?) -> Bool
extension MutableCollection where Element: Comparable {
  public mutating func sort()
}
public protocol RangeReplaceableCollection: Collection {
  init()
  mutating func append(_ newElement: Element)
  mutating func insert(_ newElement: Element, at i: Index)
  mutating func remove(at i: Index) -> Element
  mutating func removeAll(keepingCapacity keepCapacity: Bool = false)
}
extension RangeReplaceableCollection {
  public init(repeating repeatedValue: Element, count: Int)
  public init<S: Sequence>(_ elements: S) where S.Element == Element
  public mutating func append<S: Sequence>(contentsOf newElements: S) where S.Element == Element
  public mutating func insert<C: Collection>(contentsOf newElements: C, at i: Index) where C.Element == Element
  public mutating func removeFirst() -> Element
  public mutating func removeFirst(_ k: Int)
  public mutating func removeLast() -> Element
  public mutating func removeLast(_ k: Int)
  public mutating func popLast() -> Element?
  public mutating func removeAll(where shouldBeRemoved: (Element) throws -> Bool) rethrows
  public mutating func reserveCapacity(_ n: Int)
  public mutating func removeSubrange(_ bounds: Range<Index>)
  public func filter<E: Error>(_ isIncluded: (Element) throws(E) -> Bool) throws(E) -> Self
  public static func + <Other: Sequence>(lhs: Self, rhs: Other) -> Self where Element == Other.Element
  public static func + <Other: Sequence>(lhs: Other, rhs: Self) -> Self where Element == Other.Element
  public static func += <Other: Sequence>(lhs: inout Self, rhs: Other) where Element == Other.Element
}

public protocol StringProtocol: BidirectionalCollection, Comparable, Hashable, CustomStringConvertible, LosslessStringConvertible, ExpressibleByStringInterpolation {
  func lowercased() -> String
  func uppercased() -> String
  func hasPrefix(_ prefix: String) -> Bool
  func hasSuffix(_ suffix: String) -> Bool
  var utf8: String.UTF8View { get }
  var unicodeScalars: String.UnicodeScalarView { get }
}

@frozen public struct Bool: Equatable, Hashable, CustomStringConvertible, LosslessStringConvertible, ExpressibleByBooleanLiteral, Sendable, Codable {
  public init()
  public init(_ value: Bool)
  public init?(_ description: String)
  public init(booleanLiteral value: Bool)
  public var description: String { get }
  public static prefix func ! (a: Bool) -> Bool
  public static func && (lhs: Bool, rhs: @autoclosure () throws -> Bool) rethrows -> Bool
  public static func || (lhs: Bool, rhs: @autoclosure () throws -> Bool) rethrows -> Bool
  public static func == (lhs: Bool, rhs: Bool) -> Bool
  public mutating func toggle()
  public static func random() -> Bool
}

@frozen public struct Int: FixedWidthInteger, SignedInteger, Hashable, Comparable, CustomStringConvertible, Codable, Sendable, ExpressibleByIntegerLiteral {
  public typealias Stride = Int
  public typealias Magnitude = UInt
  public init()
  public init(_ value: Int)
  public init(_ value: Double)
  public init(_ value: Float)
  public init?(exactly value: Double)
  public init?(_ description: String)
  public init?(_ text: String, radix: Int = 10)
  public init(integerLiteral value: Int)
  public static var max: Int { get }
  public static var min: Int { get }
  public static var zero: Int { get }
  public var description: String { get }
  public var magnitude: UInt { get }
  public var bitWidth: Int { get }
  public static func + (lhs: Int, rhs: Int) -> Int
  public static func - (lhs: Int, rhs: Int) -> Int
  public static func * (lhs: Int, rhs: Int) -> Int
  public static func / (lhs: Int, rhs: Int) -> Int
  public static func % (lhs: Int, rhs: Int) -> Int
  public static func += (lhs: inout Int, rhs: Int)
  public static func -= (lhs: inout Int, rhs: Int)
  public static func *= (lhs: inout Int, rhs: Int)
  public static func /= (lhs: inout Int, rhs: Int)
  public static func %= (lhs: inout Int, rhs: Int)
  public static prefix func - (operand: Int) -> Int
  public static prefix func + (operand: Int) -> Int
  public static func == (lhs: Int, rhs: Int) -> Bool
  public static func < (lhs: Int, rhs: Int) -> Bool
  public func distance(to other: Int) -> Int
  public func advanced(by n: Int) -> Int
  public static func & (lhs: Int, rhs: Int) -> Int
  public static func | (lhs: Int, rhs: Int) -> Int
  public static func ^ (lhs: Int, rhs: Int) -> Int
  public static func &<< (lhs: Int, rhs: Int) -> Int
  public static func &>> (lhs: Int, rhs: Int) -> Int
  public static func != (lhs: Int, rhs: Int) -> Bool
  public static func <= (lhs: Int, rhs: Int) -> Bool
  public static func > (lhs: Int, rhs: Int) -> Bool
  public static func >= (lhs: Int, rhs: Int) -> Bool
}
public func abs<T: Comparable & SignedNumeric>(_ x: T) -> T

@frozen public struct Int8: FixedWidthInteger, SignedInteger, Hashable, Comparable, CustomStringConvertible, Codable, Sendable, ExpressibleByIntegerLiteral {
  public typealias Stride = Int
  public init(integerLiteral value: Int)
  public init(_ value: Int)
  public init?(_ description: String)
  public static var max: Int8 { get }
  public static var min: Int8 { get }
  public var description: String { get }
  public static func + (lhs: Int8, rhs: Int8) -> Int8
  public static func - (lhs: Int8, rhs: Int8) -> Int8
  public static func * (lhs: Int8, rhs: Int8) -> Int8
  public static func / (lhs: Int8, rhs: Int8) -> Int8
  public static func % (lhs: Int8, rhs: Int8) -> Int8
  public static func & (lhs: Int8, rhs: Int8) -> Int8
  public static func | (lhs: Int8, rhs: Int8) -> Int8
  public static func ^ (lhs: Int8, rhs: Int8) -> Int8
  public static func &<< (lhs: Int8, rhs: Int8) -> Int8
  public static func &>> (lhs: Int8, rhs: Int8) -> Int8
  public static func == (lhs: Int8, rhs: Int8) -> Bool
  public static func != (lhs: Int8, rhs: Int8) -> Bool
  public static func < (lhs: Int8, rhs: Int8) -> Bool
  public static func <= (lhs: Int8, rhs: Int8) -> Bool
  public static func > (lhs: Int8, rhs: Int8) -> Bool
  public static func >= (lhs: Int8, rhs: Int8) -> Bool
}
@frozen public struct Int16: FixedWidthInteger, SignedInteger, Hashable, Comparable, CustomStringConvertible, Codable, Sendable, ExpressibleByIntegerLiteral {
  public typealias Stride = Int
  public init(integerLiteral value: Int)
  public init(_ value: Int)
  public init?(_ description: String)
  public static var max: Int16 { get }
  public static var min: Int16 { get }
  public var description: String { get }
  public static func + (lhs: Int16, rhs: Int16) -> Int16
  public static func - (lhs: Int16, rhs: Int16) -> Int16
  public static func * (lhs: Int16, rhs: Int16) -> Int16
  public static func / (lhs: Int16, rhs: Int16) -> Int16
  public static func % (lhs: Int16, rhs: Int16) -> Int16
  public static func & (lhs: Int16, rhs: Int16) -> Int16
  public static func | (lhs: Int16, rhs: Int16) -> Int16
  public static func ^ (lhs: Int16, rhs: Int16) -> Int16
  public static func &<< (lhs: Int16, rhs: Int16) -> Int16
  public static func &>> (lhs: Int16, rhs: Int16) -> Int16
  public static func == (lhs: Int16, rhs: Int16) -> Bool
  public static func != (lhs: Int16, rhs: Int16) -> Bool
  public static func < (lhs: Int16, rhs: Int16) -> Bool
  public static func <= (lhs: Int16, rhs: Int16) -> Bool
  public static func > (lhs: Int16, rhs: Int16) -> Bool
  public static func >= (lhs: Int16, rhs: Int16) -> Bool
}
@frozen public struct Int32: FixedWidthInteger, SignedInteger, Hashable, Comparable, CustomStringConvertible, Codable, Sendable, ExpressibleByIntegerLiteral {
  public typealias Stride = Int
  public init(integerLiteral value: Int)
  public init(_ value: Int)
  public init?(_ description: String)
  public static var max: Int32 { get }
  public static var min: Int32 { get }
  public var description: String { get }
  public static func + (lhs: Int32, rhs: Int32) -> Int32
  public static func - (lhs: Int32, rhs: Int32) -> Int32
  public static func * (lhs: Int32, rhs: Int32) -> Int32
  public static func / (lhs: Int32, rhs: Int32) -> Int32
  public static func % (lhs: Int32, rhs: Int32) -> Int32
  public static func & (lhs: Int32, rhs: Int32) -> Int32
  public static func | (lhs: Int32, rhs: Int32) -> Int32
  public static func ^ (lhs: Int32, rhs: Int32) -> Int32
  public static func &<< (lhs: Int32, rhs: Int32) -> Int32
  public static func &>> (lhs: Int32, rhs: Int32) -> Int32
  public static func == (lhs: Int32, rhs: Int32) -> Bool
  public static func != (lhs: Int32, rhs: Int32) -> Bool
  public static func < (lhs: Int32, rhs: Int32) -> Bool
  public static func <= (lhs: Int32, rhs: Int32) -> Bool
  public static func > (lhs: Int32, rhs: Int32) -> Bool
  public static func >= (lhs: Int32, rhs: Int32) -> Bool
}
@frozen public struct Int64: FixedWidthInteger, SignedInteger, Hashable, Comparable, CustomStringConvertible, Codable, Sendable, ExpressibleByIntegerLiteral {
  public typealias Stride = Int
  public init(integerLiteral value: Int)
  public init(_ value: Int)
  public init?(_ description: String)
  public static var max: Int64 { get }
  public static var min: Int64 { get }
  public var description: String { get }
  public static func + (lhs: Int64, rhs: Int64) -> Int64
  public static func - (lhs: Int64, rhs: Int64) -> Int64
  public static func * (lhs: Int64, rhs: Int64) -> Int64
  public static func / (lhs: Int64, rhs: Int64) -> Int64
  public static func % (lhs: Int64, rhs: Int64) -> Int64
  public static func & (lhs: Int64, rhs: Int64) -> Int64
  public static func | (lhs: Int64, rhs: Int64) -> Int64
  public static func ^ (lhs: Int64, rhs: Int64) -> Int64
  public static func &<< (lhs: Int64, rhs: Int64) -> Int64
  public static func &>> (lhs: Int64, rhs: Int64) -> Int64
  public static func == (lhs: Int64, rhs: Int64) -> Bool
  public static func != (lhs: Int64, rhs: Int64) -> Bool
  public static func < (lhs: Int64, rhs: Int64) -> Bool
  public static func <= (lhs: Int64, rhs: Int64) -> Bool
  public static func > (lhs: Int64, rhs: Int64) -> Bool
  public static func >= (lhs: Int64, rhs: Int64) -> Bool
}
@frozen public struct UInt: FixedWidthInteger, UnsignedInteger, Hashable, Comparable, CustomStringConvertible, Codable, Sendable, ExpressibleByIntegerLiteral {
  public typealias Stride = Int
  public init(integerLiteral value: Int)
  public init(_ value: Int)
  public init?(_ description: String)
  public static var max: UInt { get }
  public static var min: UInt { get }
  public var description: String { get }
  public static func + (lhs: UInt, rhs: UInt) -> UInt
  public static func - (lhs: UInt, rhs: UInt) -> UInt
  public static func * (lhs: UInt, rhs: UInt) -> UInt
  public static func / (lhs: UInt, rhs: UInt) -> UInt
  public static func % (lhs: UInt, rhs: UInt) -> UInt
  public static func & (lhs: UInt, rhs: UInt) -> UInt
  public static func | (lhs: UInt, rhs: UInt) -> UInt
  public static func ^ (lhs: UInt, rhs: UInt) -> UInt
  public static func &<< (lhs: UInt, rhs: UInt) -> UInt
  public static func &>> (lhs: UInt, rhs: UInt) -> UInt
  public static func == (lhs: UInt, rhs: UInt) -> Bool
  public static func != (lhs: UInt, rhs: UInt) -> Bool
  public static func < (lhs: UInt, rhs: UInt) -> Bool
  public static func <= (lhs: UInt, rhs: UInt) -> Bool
  public static func > (lhs: UInt, rhs: UInt) -> Bool
  public static func >= (lhs: UInt, rhs: UInt) -> Bool
}
@frozen public struct UInt8: FixedWidthInteger, UnsignedInteger, Hashable, Comparable, CustomStringConvertible, Codable, Sendable, ExpressibleByIntegerLiteral {
  public typealias Stride = Int
  public init(integerLiteral value: Int)
  public init(_ value: Int)
  public init?(_ description: String)
  public init(ascii v: Unicode.Scalar)
  public static var max: UInt8 { get }
  public static var min: UInt8 { get }
  public var description: String { get }
  public static func + (lhs: UInt8, rhs: UInt8) -> UInt8
  public static func - (lhs: UInt8, rhs: UInt8) -> UInt8
  public static func * (lhs: UInt8, rhs: UInt8) -> UInt8
  public static func / (lhs: UInt8, rhs: UInt8) -> UInt8
  public static func % (lhs: UInt8, rhs: UInt8) -> UInt8
  public static func & (lhs: UInt8, rhs: UInt8) -> UInt8
  public static func | (lhs: UInt8, rhs: UInt8) -> UInt8
  public static func ^ (lhs: UInt8, rhs: UInt8) -> UInt8
  public static func &<< (lhs: UInt8, rhs: UInt8) -> UInt8
  public static func &>> (lhs: UInt8, rhs: UInt8) -> UInt8
  public static func == (lhs: UInt8, rhs: UInt8) -> Bool
  public static func != (lhs: UInt8, rhs: UInt8) -> Bool
  public static func < (lhs: UInt8, rhs: UInt8) -> Bool
  public static func <= (lhs: UInt8, rhs: UInt8) -> Bool
  public static func > (lhs: UInt8, rhs: UInt8) -> Bool
  public static func >= (lhs: UInt8, rhs: UInt8) -> Bool
}
@frozen public struct UInt16: FixedWidthInteger, UnsignedInteger, Hashable, Comparable, CustomStringConvertible, Codable, Sendable, ExpressibleByIntegerLiteral {
  public typealias Stride = Int
  public init(integerLiteral value: Int)
  public init(_ value: Int)
  public init?(_ description: String)
  public static var max: UInt16 { get }
  public static var min: UInt16 { get }
  public var description: String { get }
  public static func + (lhs: UInt16, rhs: UInt16) -> UInt16
  public static func - (lhs: UInt16, rhs: UInt16) -> UInt16
  public static func * (lhs: UInt16, rhs: UInt16) -> UInt16
  public static func / (lhs: UInt16, rhs: UInt16) -> UInt16
  public static func % (lhs: UInt16, rhs: UInt16) -> UInt16
  public static func & (lhs: UInt16, rhs: UInt16) -> UInt16
  public static func | (lhs: UInt16, rhs: UInt16) -> UInt16
  public static func ^ (lhs: UInt16, rhs: UInt16) -> UInt16
  public static func &<< (lhs: UInt16, rhs: UInt16) -> UInt16
  public static func &>> (lhs: UInt16, rhs: UInt16) -> UInt16
  public static func == (lhs: UInt16, rhs: UInt16) -> Bool
  public static func != (lhs: UInt16, rhs: UInt16) -> Bool
  public static func < (lhs: UInt16, rhs: UInt16) -> Bool
  public static func <= (lhs: UInt16, rhs: UInt16) -> Bool
  public static func > (lhs: UInt16, rhs: UInt16) -> Bool
  public static func >= (lhs: UInt16, rhs: UInt16) -> Bool
}
@frozen public struct UInt32: FixedWidthInteger, UnsignedInteger, Hashable, Comparable, CustomStringConvertible, Codable, Sendable, ExpressibleByIntegerLiteral {
  public typealias Stride = Int
  public init(integerLiteral value: Int)
  public init(_ value: Int)
  public init?(_ description: String)
  public static var max: UInt32 { get }
  public static var min: UInt32 { get }
  public var description: String { get }
  public static func + (lhs: UInt32, rhs: UInt32) -> UInt32
  public static func - (lhs: UInt32, rhs: UInt32) -> UInt32
  public static func * (lhs: UInt32, rhs: UInt32) -> UInt32
  public static func / (lhs: UInt32, rhs: UInt32) -> UInt32
  public static func % (lhs: UInt32, rhs: UInt32) -> UInt32
  public static func & (lhs: UInt32, rhs: UInt32) -> UInt32
  public static func | (lhs: UInt32, rhs: UInt32) -> UInt32
  public static func ^ (lhs: UInt32, rhs: UInt32) -> UInt32
  public static func &<< (lhs: UInt32, rhs: UInt32) -> UInt32
  public static func &>> (lhs: UInt32, rhs: UInt32) -> UInt32
  public static func == (lhs: UInt32, rhs: UInt32) -> Bool
  public static func != (lhs: UInt32, rhs: UInt32) -> Bool
  public static func < (lhs: UInt32, rhs: UInt32) -> Bool
  public static func <= (lhs: UInt32, rhs: UInt32) -> Bool
  public static func > (lhs: UInt32, rhs: UInt32) -> Bool
  public static func >= (lhs: UInt32, rhs: UInt32) -> Bool
}
@frozen public struct UInt64: FixedWidthInteger, UnsignedInteger, Hashable, Comparable, CustomStringConvertible, Codable, Sendable, ExpressibleByIntegerLiteral {
  public typealias Stride = Int
  public init(integerLiteral value: Int)
  public init(_ value: Int)
  public init?(_ description: String)
  public static var max: UInt64 { get }
  public static var min: UInt64 { get }
  public var description: String { get }
  public static func + (lhs: UInt64, rhs: UInt64) -> UInt64
  public static func - (lhs: UInt64, rhs: UInt64) -> UInt64
  public static func * (lhs: UInt64, rhs: UInt64) -> UInt64
  public static func / (lhs: UInt64, rhs: UInt64) -> UInt64
  public static func % (lhs: UInt64, rhs: UInt64) -> UInt64
  public static func & (lhs: UInt64, rhs: UInt64) -> UInt64
  public static func | (lhs: UInt64, rhs: UInt64) -> UInt64
  public static func ^ (lhs: UInt64, rhs: UInt64) -> UInt64
  public static func &<< (lhs: UInt64, rhs: UInt64) -> UInt64
  public static func &>> (lhs: UInt64, rhs: UInt64) -> UInt64
  public static func == (lhs: UInt64, rhs: UInt64) -> Bool
  public static func != (lhs: UInt64, rhs: UInt64) -> Bool
  public static func < (lhs: UInt64, rhs: UInt64) -> Bool
  public static func <= (lhs: UInt64, rhs: UInt64) -> Bool
  public static func > (lhs: UInt64, rhs: UInt64) -> Bool
  public static func >= (lhs: UInt64, rhs: UInt64) -> Bool
}

@frozen public struct Duration: Sendable, Hashable, Comparable, AdditiveArithmetic, CustomStringConvertible, Codable {
  public init(secondsComponent: Int64, attosecondsComponent: Int64)
  public var components: (seconds: Int64, attoseconds: Int64) { get }
  public static func seconds<T: BinaryInteger>(_ seconds: T) -> Duration
  public static func seconds(_ seconds: Double) -> Duration
  public static func milliseconds<T: BinaryInteger>(_ milliseconds: T) -> Duration
  public static func milliseconds(_ milliseconds: Double) -> Duration
  public static func microseconds<T: BinaryInteger>(_ microseconds: T) -> Duration
  public static func microseconds(_ microseconds: Double) -> Duration
  public static func nanoseconds<T: BinaryInteger>(_ nanoseconds: T) -> Duration
  public static func nanoseconds(_ nanoseconds: Double) -> Duration
  public static var zero: Duration { get }
  public var description: String { get }
  public static func == (lhs: Duration, rhs: Duration) -> Bool
  public static func < (lhs: Duration, rhs: Duration) -> Bool
  public static func + (lhs: Duration, rhs: Duration) -> Duration
  public static func - (lhs: Duration, rhs: Duration) -> Duration
  public static func += (lhs: inout Duration, rhs: Duration)
  public static func -= (lhs: inout Duration, rhs: Duration)
  public static func / (lhs: Duration, rhs: Double) -> Duration
  public static func /= (lhs: inout Duration, rhs: Double)
  public static func / <T: BinaryInteger>(lhs: Duration, rhs: T) -> Duration
  public static func /= <T: BinaryInteger>(lhs: inout Duration, rhs: T)
  public static func / (lhs: Duration, rhs: Duration) -> Double
  public static func * (lhs: Duration, rhs: Double) -> Duration
  public static func * <T: BinaryInteger>(lhs: Duration, rhs: T) -> Duration
  public static func *= <T: BinaryInteger>(lhs: inout Duration, rhs: T)
}
@frozen public struct Double: BinaryFloatingPoint, Hashable, Comparable, CustomStringConvertible, LosslessStringConvertible, Codable, Sendable, ExpressibleByIntegerLiteral, ExpressibleByFloatLiteral {
  public typealias Stride = Double
  public typealias Magnitude = Double
  public init()
  public init(_ value: Int)
  public init(_ value: Double)
  public init(_ value: Float)
  public init?(_ text: String)
  public init?<S: StringProtocol>(_ text: S)
  public init(integerLiteral value: Int)
  public init(floatLiteral value: Double)
  public static var pi: Double { get }
  public static var infinity: Double { get }
  public static var nan: Double { get }
  public static var zero: Double { get }
  public static var greatestFiniteMagnitude: Double { get }
  public static var leastNonzeroMagnitude: Double { get }
  public var description: String { get }
  public var magnitude: Double { get }
  public static func + (lhs: Double, rhs: Double) -> Double
  public static func - (lhs: Double, rhs: Double) -> Double
  public static func * (lhs: Double, rhs: Double) -> Double
  public static func / (lhs: Double, rhs: Double) -> Double
  public static func += (lhs: inout Double, rhs: Double)
  public static func -= (lhs: inout Double, rhs: Double)
  public static func *= (lhs: inout Double, rhs: Double)
  public static func /= (lhs: inout Double, rhs: Double)
  public static prefix func - (operand: Double) -> Double
  public func distance(to other: Double) -> Double
  public func advanced(by n: Double) -> Double
}
@frozen public struct Float: BinaryFloatingPoint, Hashable, Comparable, CustomStringConvertible, LosslessStringConvertible, Codable, Sendable, ExpressibleByIntegerLiteral, ExpressibleByFloatLiteral {
  public typealias Stride = Float
  public init()
  public init(_ value: Int)
  public init(_ value: Double)
  public init(_ value: Float)
  public init?(_ text: String)
  public init?<S: StringProtocol>(_ text: S)
  public init(integerLiteral value: Int)
  public init(floatLiteral value: Double)
  public static var pi: Float { get }
  public static var infinity: Float { get }
  public static var nan: Float { get }
  public static var zero: Float { get }
  public var description: String { get }
  public static func + (lhs: Float, rhs: Float) -> Float
  public static func - (lhs: Float, rhs: Float) -> Float
  public static func * (lhs: Float, rhs: Float) -> Float
  public static func / (lhs: Float, rhs: Float) -> Float
  public static prefix func - (operand: Float) -> Float
}

public typealias UnicodeScalar = Unicode.Scalar
public enum Unicode {
  @frozen public struct Scalar: Equatable, Hashable, Comparable, CustomStringConvertible, ExpressibleByUnicodeScalarLiteral {
    public init(unicodeScalarLiteral value: String)
    public init(_ v: UInt8)
    public init?(_ v: UInt32)
    public init?(_ v: Int)
    public var value: UInt32 { get }
    public var description: String { get }
    public var properties: Unicode.Scalar.Properties { get }
    public struct Properties { public var isAlphabetic: Bool { get }; public var isWhitespace: Bool { get }; public var isUppercase: Bool { get }; public var isLowercase: Bool { get }; public var isEmoji: Bool { get } }
    public func escaped(asASCII forceASCII: Bool) -> String
    public var isASCII: Bool { get }
  }
}

@frozen public struct Character: Equatable, Hashable, Comparable, CustomStringConvertible, ExpressibleByExtendedGraphemeClusterLiteral, Sendable {
  public init(_ content: String)
  public init(_ content: Unicode.Scalar)
  public init(extendedGraphemeClusterLiteral value: String)
  public init(unicodeScalarLiteral value: String)
  public var description: String { get }
  public var isLetter: Bool { get }
  public var isNumber: Bool { get }
  public var isWholeNumber: Bool { get }
  public var isWhitespace: Bool { get }
  public var isNewline: Bool { get }
  public var isPunctuation: Bool { get }
  public var isSymbol: Bool { get }
  public var isUppercase: Bool { get }
  public var isLowercase: Bool { get }
  public var isCased: Bool { get }
  public var isASCII: Bool { get }
  public var isHexDigit: Bool { get }
  public var isMathSymbol: Bool { get }
  public var isCurrencySymbol: Bool { get }
  public var asciiValue: UInt8? { get }
  public var wholeNumberValue: Int? { get }
  public var hexDigitValue: Int? { get }
  public var unicodeScalars: String.UnicodeScalarView { get }
  public var utf8: String.UTF8View { get }
  public func uppercased() -> String
  public func lowercased() -> String
  public static func == (lhs: Character, rhs: Character) -> Bool
  public static func < (lhs: Character, rhs: Character) -> Bool
}

@frozen public struct String: StringProtocol, RangeReplaceableCollection, BidirectionalCollection, Hashable, Comparable, CustomStringConvertible, CustomDebugStringConvertible, LosslessStringConvertible, ExpressibleByStringLiteral, ExpressibleByStringInterpolation, TextOutputStream, Codable, Sendable {
  public typealias Element = Character
  public typealias SubSequence = Substring
  public typealias Iterator = IndexingIterator<String>
  public struct Index: Comparable, Hashable {}
  public struct UTF8View: BidirectionalCollection { public typealias Element = UInt8; public typealias Index = String.Index; public typealias SubSequence = Substring.UTF8View; public var count: Int { get } }
  public struct UnicodeScalarView: BidirectionalCollection { public typealias Element = Unicode.Scalar; public typealias Index = String.Index; public typealias SubSequence = Substring.UnicodeScalarView; public var count: Int { get } }
  public init()
  public init(_ c: Character)
  public init(_ substring: Substring)
  public init<T: LosslessStringConvertible>(_ value: T)
  public init<S: Sequence>(_ characters: S) where S.Element == Character
  public init<T: BinaryInteger>(_ value: T, radix: Int = 10, uppercase: Bool = false)
  public init<Subject>(describing instance: Subject)
  public init<Subject>(reflecting subject: Subject)
  public init(repeating repeatedValue: String, count: Int)
  public init(repeating repeatedValue: Character, count: Int)
  public init(stringLiteral value: String)
  public var count: Int { get }
  public var isEmpty: Bool { get }
  public var description: String { get }
  public var debugDescription: String { get }
  public var startIndex: String.Index { get }
  public var endIndex: String.Index { get }
  public var first: Character? { get }
  public var last: Character? { get }
  public var utf8: String.UTF8View { get }
  public var unicodeScalars: String.UnicodeScalarView { get }
  public subscript(i: String.Index) -> Character { get }
  public subscript(r: Range<String.Index>) -> Substring { get }
  public subscript(r: PartialRangeFrom<String.Index>) -> Substring { get }
  public subscript(r: PartialRangeUpTo<String.Index>) -> Substring { get }
  public subscript(r: PartialRangeThrough<String.Index>) -> Substring { get }
  public subscript(r: ClosedRange<String.Index>) -> Substring { get }
  public func index(after i: String.Index) -> String.Index
  public func index(before i: String.Index) -> String.Index
  public func lowercased() -> String
  public func uppercased() -> String
  public func hasPrefix(_ prefix: String) -> Bool
  public func hasSuffix(_ suffix: String) -> Bool
  public func contains(_ element: Character) -> Bool
  public func split(separator: Character, maxSplits: Int = Int.max, omittingEmptySubsequences: Bool = true) -> [Substring]
  public func split(separator: String, maxSplits: Int = Int.max, omittingEmptySubsequences: Bool = true) -> [Substring]
  public func reversed() -> ReversedCollection<String>
  public mutating func append(_ c: Character)
  public mutating func append(_ other: String)
  public mutating func append(contentsOf newElements: String)
  public mutating func insert(_ newElement: Character, at i: String.Index)
  public mutating func remove(at i: String.Index) -> Character
  public mutating func removeAll()
  public func dropFirst(_ k: Int = 1) -> Substring
  public func dropLast(_ k: Int = 1) -> Substring
  public func prefix(_ maxLength: Int) -> Substring
  public func suffix(_ maxLength: Int) -> Substring
  public static func + (lhs: String, rhs: String) -> String
  public static func += (lhs: inout String, rhs: String)
  public static func == (lhs: String, rhs: String) -> Bool
  public static func < (lhs: String, rhs: String) -> Bool
  public func replacing(_ other: String, with replacement: String) -> String
  public func firstRange(of other: String) -> Range<String.Index>?
  public func ranges(of other: String) -> [Range<String.Index>]
  public func trimmingPrefix(_ prefix: String) -> Substring
  public mutating func replaceSubrange(_ bounds: Range<String.Index>, with newElements: String)
}
@frozen public struct Substring: StringProtocol, RangeReplaceableCollection, BidirectionalCollection, Hashable, Comparable, CustomStringConvertible, CustomDebugStringConvertible, LosslessStringConvertible, ExpressibleByStringLiteral, Sendable {
  public typealias Element = Character
  public typealias Index = String.Index
  public typealias SubSequence = Substring
  public typealias Iterator = IndexingIterator<Substring>
  public struct UTF8View: BidirectionalCollection { public typealias Element = UInt8; public typealias Index = String.Index; public typealias SubSequence = Substring.UTF8View }
  public struct UnicodeScalarView: BidirectionalCollection { public typealias Element = Unicode.Scalar; public typealias Index = String.Index; public typealias SubSequence = Substring.UnicodeScalarView }
  public init()
  public init(_ s: String)
  public init(stringLiteral value: String)
  public init?(_ description: String)
  public var count: Int { get }
  public var isEmpty: Bool { get }
  public var description: String { get }
  public var debugDescription: String { get }
  public var startIndex: String.Index { get }
  public var endIndex: String.Index { get }
  public var base: String { get }
  public subscript(i: String.Index) -> Character { get }
  public subscript(r: Range<String.Index>) -> Substring { get }
  public subscript(r: ClosedRange<String.Index>) -> Substring { get }
  public subscript(r: PartialRangeFrom<String.Index>) -> Substring { get }
  public subscript(r: PartialRangeUpTo<String.Index>) -> Substring { get }
  public subscript(r: PartialRangeThrough<String.Index>) -> Substring { get }
  public func index(after i: String.Index) -> String.Index
  public func index(before i: String.Index) -> String.Index
  public func lowercased() -> String
  public func uppercased() -> String
  public func split(separator: Character, maxSplits: Int = Int.max, omittingEmptySubsequences: Bool = true) -> [Substring]
}
extension StringProtocol {
  public static func == <RHS: StringProtocol>(lhs: Self, rhs: RHS) -> Bool
  public static func != <RHS: StringProtocol>(lhs: Self, rhs: RHS) -> Bool
  public static func < <RHS: StringProtocol>(lhs: Self, rhs: RHS) -> Bool
  public static func > <RHS: StringProtocol>(lhs: Self, rhs: RHS) -> Bool
  public static func <= <RHS: StringProtocol>(lhs: Self, rhs: RHS) -> Bool
  public static func >= <RHS: StringProtocol>(lhs: Self, rhs: RHS) -> Bool
  public func hasPrefix<Prefix: StringProtocol>(_ prefix: Prefix) -> Bool
  public func hasSuffix<Suffix: StringProtocol>(_ suffix: Suffix) -> Bool
  public func contains(_ other: String) -> Bool
  public func contains(_ other: Substring) -> Bool
}

@frozen public struct Array<Element>: RandomAccessCollection, MutableCollection, RangeReplaceableCollection, ExpressibleByArrayLiteral, CustomStringConvertible, CustomDebugStringConvertible, Sendable {
  public typealias Index = Int
  public typealias SubSequence = ArraySlice<Element>
  public typealias Iterator = IndexingIterator<Array<Element>>
  public typealias ArrayLiteralElement = Element
  public init()
  public init<S: Sequence>(_ s: S) where S.Element == Element
  public init(repeating repeatedValue: Element, count: Int)
  public init(arrayLiteral elements: Element...)
  public var count: Int { get }
  public var capacity: Int { get }
  public var isEmpty: Bool { get }
  public var startIndex: Int { get }
  public var endIndex: Int { get }
  public var first: Element? { get }
  public var last: Element? { get }
  public var description: String { get }
  public var debugDescription: String { get }
  public var indices: Range<Int> { get }
  public subscript(index: Int) -> Element { get set }
  public subscript(bounds: Range<Int>) -> ArraySlice<Element> { get set }
  public subscript(bounds: ClosedRange<Int>) -> ArraySlice<Element> { get set }
  public subscript(bounds: PartialRangeFrom<Int>) -> ArraySlice<Element> { get }
  public subscript(bounds: PartialRangeUpTo<Int>) -> ArraySlice<Element> { get }
  public subscript(bounds: PartialRangeThrough<Int>) -> ArraySlice<Element> { get }
  public func index(after i: Int) -> Int
  public func index(before i: Int) -> Int
  public mutating func append(_ newElement: Element)
  public mutating func append<S: Sequence>(contentsOf newElements: S) where S.Element == Element
  public mutating func insert(_ newElement: Element, at i: Int)
  public mutating func remove(at index: Int) -> Element
  public mutating func removeFirst() -> Element
  public mutating func removeLast() -> Element
  public mutating func removeAll(keepingCapacity keepCapacity: Bool = false)
  public mutating func removeAll(where shouldBeRemoved: (Element) throws -> Bool) rethrows
  public func dropFirst(_ k: Int = 1) -> ArraySlice<Element>
  public func dropLast(_ k: Int = 1) -> ArraySlice<Element>
  public func prefix(_ maxLength: Int) -> ArraySlice<Element>
  public func suffix(_ maxLength: Int) -> ArraySlice<Element>
  public func reversed() -> ReversedCollection<Array<Element>>
  public static func + (lhs: [Element], rhs: [Element]) -> [Element]
  public static func += (lhs: inout [Element], rhs: [Element])
}
extension Array: Equatable where Element: Equatable { public static func == (lhs: [Element], rhs: [Element]) -> Bool }
extension Array: Hashable where Element: Hashable {}
@frozen public struct ContiguousArray<Element>: RandomAccessCollection, MutableCollection, RangeReplaceableCollection, ExpressibleByArrayLiteral, CustomStringConvertible, CustomDebugStringConvertible, Sendable {
  public typealias Index = Int
  public typealias SubSequence = ArraySlice<Element>
  public typealias Iterator = IndexingIterator<ContiguousArray<Element>>
  public typealias ArrayLiteralElement = Element
  public init()
  public init<S: Sequence>(_ s: S) where S.Element == Element
  public init(repeating repeatedValue: Element, count: Int)
  public init(arrayLiteral elements: Element...)
  public var count: Int { get }
  public var capacity: Int { get }
  public var isEmpty: Bool { get }
  public var startIndex: Int { get }
  public var endIndex: Int { get }
  public var first: Element? { get }
  public var last: Element? { get }
  public var description: String { get }
  public var debugDescription: String { get }
  public var indices: Range<Int> { get }
  public subscript(index: Int) -> Element { get set }
  public subscript(bounds: Range<Int>) -> ArraySlice<Element> { get set }
  public subscript(bounds: ClosedRange<Int>) -> ArraySlice<Element> { get set }
  public subscript(bounds: PartialRangeFrom<Int>) -> ArraySlice<Element> { get }
  public subscript(bounds: PartialRangeUpTo<Int>) -> ArraySlice<Element> { get }
  public subscript(bounds: PartialRangeThrough<Int>) -> ArraySlice<Element> { get }
  public func index(after i: Int) -> Int
  public func index(before i: Int) -> Int
  public mutating func append(_ newElement: Element)
  public mutating func append<S: Sequence>(contentsOf newElements: S) where S.Element == Element
  public mutating func insert(_ newElement: Element, at i: Int)
  public mutating func remove(at index: Int) -> Element
  public mutating func removeFirst() -> Element
  public mutating func removeLast() -> Element
  public mutating func removeAll(keepingCapacity keepCapacity: Bool = false)
  public mutating func removeAll(where shouldBeRemoved: (Element) throws -> Bool) rethrows
  public func dropFirst(_ k: Int = 1) -> ArraySlice<Element>
  public func dropLast(_ k: Int = 1) -> ArraySlice<Element>
  public func prefix(_ maxLength: Int) -> ArraySlice<Element>
  public func suffix(_ maxLength: Int) -> ArraySlice<Element>
  public func reversed() -> ReversedCollection<ContiguousArray<Element>>
}
extension ContiguousArray: Equatable where Element: Equatable { public static func == (lhs: ContiguousArray<Element>, rhs: ContiguousArray<Element>) -> Bool }
extension ContiguousArray: Hashable where Element: Hashable {}
@frozen public struct ArraySlice<Element>: RandomAccessCollection, MutableCollection, RangeReplaceableCollection, ExpressibleByArrayLiteral, CustomStringConvertible, CustomDebugStringConvertible {
  public typealias Index = Int
  public typealias SubSequence = ArraySlice<Element>
  public typealias Iterator = IndexingIterator<ArraySlice<Element>>
  public typealias ArrayLiteralElement = Element
  public init()
  public var count: Int { get }
  public var startIndex: Int { get }
  public var endIndex: Int { get }
  public var description: String { get }
  public var debugDescription: String { get }
  public subscript(index: Int) -> Element { get set }
  public subscript(bounds: Range<Int>) -> ArraySlice<Element> { get }
  public func index(after i: Int) -> Int
  public func index(before i: Int) -> Int
}
extension ArraySlice: Equatable where Element: Equatable { public static func == (lhs: ArraySlice<Element>, rhs: ArraySlice<Element>) -> Bool }
@frozen public struct ReversedCollection<Base: BidirectionalCollection>: BidirectionalCollection {
  public typealias Element = Base.Element
  public typealias Index = Int
  public typealias SubSequence = ReversedCollection<Base>
  public typealias Iterator = IndexingIterator<ReversedCollection<Base>>
  public subscript(position: Int) -> Base.Element { get }
  public var startIndex: Int { get }
  public var endIndex: Int { get }
  public func index(after i: Int) -> Int
  public func index(before i: Int) -> Int
}
@frozen public struct EnumeratedSequence<Base: Sequence>: Sequence {
  public typealias Element = (offset: Int, element: Base.Element)
  public typealias Iterator = IndexingIterator<[(offset: Int, element: Base.Element)]>
}
@frozen public struct Zip2Sequence<Sequence1: Sequence, Sequence2: Sequence>: Sequence {
  public typealias Element = (Sequence1.Element, Sequence2.Element)
  public typealias Iterator = IndexingIterator<[(Sequence1.Element, Sequence2.Element)]>
}
public func zip<Sequence1: Sequence, Sequence2: Sequence>(_ sequence1: Sequence1, _ sequence2: Sequence2) -> Zip2Sequence<Sequence1, Sequence2>

@frozen public struct Dictionary<Key: Hashable, Value>: Collection, ExpressibleByDictionaryLiteral, CustomStringConvertible, CustomDebugStringConvertible, Sendable {
  public typealias Element = (key: Key, value: Value)
  public typealias Index = DictionaryIndex<Key, Value>
  public typealias SubSequence = Slice<Dictionary<Key, Value>>
  public typealias Iterator = IndexingIterator<[(key: Key, value: Value)]>
  public struct Keys: Collection, Equatable, CustomStringConvertible { public typealias Element = Key; public typealias Index = DictionaryIndex<Key, Value>; public typealias SubSequence = Slice<Dictionary<Key, Value>.Keys>; public typealias Iterator = IndexingIterator<[Key]>; public var count: Int { get }; public var isEmpty: Bool { get }; public var description: String { get } }
  public struct Values: Collection, MutableCollection, CustomStringConvertible { public typealias Element = Value; public typealias Index = DictionaryIndex<Key, Value>; public typealias SubSequence = Slice<Dictionary<Key, Value>.Values>; public typealias Iterator = IndexingIterator<[Value]>; public var count: Int { get }; public var isEmpty: Bool { get }; public var description: String { get } }
  public init()
  public init(minimumCapacity: Int)
  public init<S: Sequence>(uniqueKeysWithValues keysAndValues: S) where S.Element == (Key, Value)
  public init<S: Sequence>(_ keysAndValues: S, uniquingKeysWith combine: (Value, Value) throws -> Value) rethrows where S.Element == (Key, Value)
  public init<S: Sequence>(grouping values: S, by keyForValue: (S.Element) throws -> Key) rethrows where Value == [S.Element]
  public var count: Int { get }
  public var isEmpty: Bool { get }
  public var keys: Dictionary<Key, Value>.Keys { get }
  public var values: Dictionary<Key, Value>.Values { get }
  public var description: String { get }
  public var debugDescription: String { get }
  public var startIndex: DictionaryIndex<Key, Value> { get }
  public var endIndex: DictionaryIndex<Key, Value> { get }
  public subscript(key: Key) -> Value? { get set }
  public subscript(key: Key, default defaultValue: @autoclosure () -> Value) -> Value { get set }
  public subscript(position: DictionaryIndex<Key, Value>) -> (key: Key, value: Value) { get }
  public func index(after i: DictionaryIndex<Key, Value>) -> DictionaryIndex<Key, Value>
  public func index(forKey key: Key) -> DictionaryIndex<Key, Value>?
  public mutating func updateValue(_ value: Value, forKey key: Key) -> Value?
  public mutating func removeValue(forKey key: Key) -> Value?
  public mutating func removeAll(keepingCapacity keepCapacity: Bool = false)
  public mutating func merge(_ other: [Key: Value], uniquingKeysWith combine: (Value, Value) throws -> Value) rethrows
  public func merging(_ other: [Key: Value], uniquingKeysWith combine: (Value, Value) throws -> Value) rethrows -> [Key: Value]
  public func mapValues<T, E: Error>(_ transform: (Value) throws(E) -> T) throws(E) -> [Key: T]
  public func compactMapValues<T>(_ transform: (Value) throws -> T?) rethrows -> [Key: T]
  public func filter<E: Error>(_ isIncluded: ((key: Key, value: Value)) throws(E) -> Bool) throws(E) -> [Key: Value]
}
extension Dictionary: Equatable where Value: Equatable { public static func == (lhs: [Key: Value], rhs: [Key: Value]) -> Bool }
public struct DictionaryIndex<Key: Hashable, Value>: Comparable {}
public struct Slice<Base: Collection>: Collection { public typealias Element = Base.Element; public typealias Index = Base.Index; public typealias SubSequence = Slice<Base>; public typealias Iterator = IndexingIterator<Slice<Base>> }

@frozen public struct Set<Element: Hashable>: Collection, SetAlgebra, ExpressibleByArrayLiteral, CustomStringConvertible, CustomDebugStringConvertible, Hashable, Sendable {
  public typealias Index = SetIndex<Element>
  public typealias SubSequence = Slice<Set<Element>>
  public typealias Iterator = IndexingIterator<[Element]>
  public typealias ArrayLiteralElement = Element
  public init()
  public init<S: Sequence>(_ sequence: S) where S.Element == Element
  public var count: Int { get }
  public var isEmpty: Bool { get }
  public var description: String { get }
  public var debugDescription: String { get }
  public var startIndex: SetIndex<Element> { get }
  public var endIndex: SetIndex<Element> { get }
  public subscript(position: SetIndex<Element>) -> Element { get }
  public func index(after i: SetIndex<Element>) -> SetIndex<Element>
  public func contains(_ member: Element) -> Bool
  public mutating func insert(_ newMember: Element) -> (inserted: Bool, memberAfterInsert: Element)
  public mutating func remove(_ member: Element) -> Element?
  public mutating func removeAll(keepingCapacity keepCapacity: Bool = false)
  public mutating func update(with newMember: Element) -> Element?
  public func union<S: Sequence>(_ other: S) -> Set<Element> where S.Element == Element
  public func intersection<S: Sequence>(_ other: S) -> Set<Element> where S.Element == Element
  public func subtracting<S: Sequence>(_ other: S) -> Set<Element> where S.Element == Element
  public func symmetricDifference<S: Sequence>(_ other: S) -> Set<Element> where S.Element == Element
  public mutating func formUnion<S: Sequence>(_ other: S) where S.Element == Element
  public mutating func formIntersection<S: Sequence>(_ other: S) where S.Element == Element
  public mutating func subtract<S: Sequence>(_ other: S) where S.Element == Element
  public func isSubset(of other: Set<Element>) -> Bool
  public func isSuperset(of other: Set<Element>) -> Bool
  public func isDisjoint(with other: Set<Element>) -> Bool
  public func isStrictSubset(of other: Set<Element>) -> Bool
  public func filter<E: Error>(_ isIncluded: (Element) throws(E) -> Bool) throws(E) -> Set<Element>
  public static func == (lhs: Set<Element>, rhs: Set<Element>) -> Bool
}
public protocol SetAlgebra: Equatable, ExpressibleByArrayLiteral {
  associatedtype Element
  init()
  func contains(_ member: Element) -> Bool
  func union(_ other: Self) -> Self
  func intersection(_ other: Self) -> Self
  func symmetricDifference(_ other: Self) -> Self
  mutating func insert(_ newMember: Element) -> (inserted: Bool, memberAfterInsert: Element)
  mutating func remove(_ member: Element) -> Element?
  mutating func formUnion(_ other: Self)
  mutating func formIntersection(_ other: Self)
  mutating func formSymmetricDifference(_ other: Self)
}
extension SetAlgebra {
  public init(arrayLiteral: Element...)
  public func subtracting(_ other: Self) -> Self
  public func isSubset(of other: Self) -> Bool
  public func isSuperset(of other: Self) -> Bool
  public func isDisjoint(with other: Self) -> Bool
  public var isEmpty: Bool { get }
  public mutating func subtract(_ other: Self)
}
public protocol OptionSet: SetAlgebra, RawRepresentable {
  associatedtype Element = Self
  init(rawValue: RawValue)
}
extension OptionSet where RawValue: FixedWidthInteger {
  public init()
  public func union(_ other: Self) -> Self
  public func intersection(_ other: Self) -> Self
  public func symmetricDifference(_ other: Self) -> Self
  public func contains(_ member: Self) -> Bool
  public mutating func insert(_ newMember: Self) -> (inserted: Bool, memberAfterInsert: Self)
  public mutating func remove(_ member: Self) -> Self?
  public mutating func formUnion(_ other: Self)
  public mutating func formIntersection(_ other: Self)
  public mutating func formSymmetricDifference(_ other: Self)
}
public struct SetIndex<Element: Hashable>: Comparable {}

@frozen public enum Optional<Wrapped>: ExpressibleByNilLiteral {
  case none
  case some(Wrapped)
  public init(_ some: Wrapped)
  public init(nilLiteral: ())
  public func map<E: Error, U>(_ transform: (Wrapped) throws(E) -> U) throws(E) -> U?
  public func flatMap<E: Error, U>(_ transform: (Wrapped) throws(E) -> U?) throws(E) -> U?
  public var unsafelyUnwrapped: Wrapped { get }
}
extension Optional: Equatable where Wrapped: Equatable { public static func == (lhs: Wrapped?, rhs: Wrapped?) -> Bool }
@frozen public struct _OptionalNilComparisonType: ExpressibleByNilLiteral { public init(nilLiteral: ()) }
extension Optional {
  public static func ~= (lhs: _OptionalNilComparisonType, rhs: Wrapped?) -> Bool
  public static func == (lhs: Wrapped?, rhs: _OptionalNilComparisonType) -> Bool
  public static func != (lhs: Wrapped?, rhs: _OptionalNilComparisonType) -> Bool
  public static func == (lhs: _OptionalNilComparisonType, rhs: Wrapped?) -> Bool
  public static func != (lhs: _OptionalNilComparisonType, rhs: Wrapped?) -> Bool
}
@available(*, unavailable, message: "For floating point numbers use truncatingRemainder instead")
public func % <T: BinaryFloatingPoint>(lhs: T, rhs: T) -> T
@available(*, unavailable, message: "For floating point numbers use formTruncatingRemainder instead")
public func %= <T: BinaryFloatingPoint>(lhs: inout T, rhs: T)
extension Array {
  public static func += (lhs: inout Array<Element>, rhs: Array<Element>)
}
extension FloatingPoint {
  public static func == (lhs: Self, rhs: Self) -> Bool
  public static func < (lhs: Self, rhs: Self) -> Bool
  public static func <= (lhs: Self, rhs: Self) -> Bool
  public static func > (lhs: Self, rhs: Self) -> Bool
  public static func >= (lhs: Self, rhs: Self) -> Bool
}
extension Strideable {
  public static func < (x: Self, y: Self) -> Bool
  public static func == (x: Self, y: Self) -> Bool
}
extension BinaryInteger {
  public static func != (lhs: Self, rhs: Self) -> Bool
  public static func <= (lhs: Self, rhs: Self) -> Bool
  public static func >= (lhs: Self, rhs: Self) -> Bool
  public static func > (lhs: Self, rhs: Self) -> Bool
}
extension BinaryInteger {
  public static func == <Other: BinaryInteger>(lhs: Self, rhs: Other) -> Bool
  public static func != <Other: BinaryInteger>(lhs: Self, rhs: Other) -> Bool
  public static func < <Other: BinaryInteger>(lhs: Self, rhs: Other) -> Bool
  public static func <= <Other: BinaryInteger>(lhs: Self, rhs: Other) -> Bool
  public static func > <Other: BinaryInteger>(lhs: Self, rhs: Other) -> Bool
  public static func >= <Other: BinaryInteger>(lhs: Self, rhs: Other) -> Bool
  public static func << <RHS: BinaryInteger>(lhs: Self, rhs: RHS) -> Self
  public static func >> <RHS: BinaryInteger>(lhs: Self, rhs: RHS) -> Self
}
extension Optional: Hashable where Wrapped: Hashable {}
extension Optional: CustomDebugStringConvertible { public var debugDescription: String { get } }
public func ?? <T>(optional: T?, defaultValue: @autoclosure () throws -> T) rethrows -> T
public func ?? <T>(optional: T?, defaultValue: @autoclosure () throws -> T?) rethrows -> T?

@frozen public struct Range<Bound: Comparable>: Equatable, CustomStringConvertible {
  public init(uncheckedBounds bounds: (lower: Bound, upper: Bound))
  public var lowerBound: Bound { get }
  public var upperBound: Bound { get }
  public var isEmpty: Bool { get }
  public var description: String { get }
  public func contains(_ element: Bound) -> Bool
  public func clamped(to limits: Range<Bound>) -> Range<Bound>
  public func overlaps(_ other: Range<Bound>) -> Bool
  public static func ~= (pattern: Range<Bound>, value: Bound) -> Bool
}
extension Range: Sequence, Collection, BidirectionalCollection, RandomAccessCollection where Bound: Strideable, Bound.Stride: SignedInteger {
  public typealias Element = Bound
  public typealias Index = Bound
  public typealias SubSequence = Range<Bound>
  public typealias Iterator = IndexingIterator<Range<Bound>>
  public var count: Int { get }
}
@frozen public struct ClosedRange<Bound: Comparable>: Equatable, CustomStringConvertible {
  public init(uncheckedBounds bounds: (lower: Bound, upper: Bound))
  public var lowerBound: Bound { get }
  public var upperBound: Bound { get }
  public var isEmpty: Bool { get }
  public var description: String { get }
  public func contains(_ element: Bound) -> Bool
  public func clamped(to limits: ClosedRange<Bound>) -> ClosedRange<Bound>
  public func overlaps(_ other: ClosedRange<Bound>) -> Bool
  public static func ~= (pattern: ClosedRange<Bound>, value: Bound) -> Bool
}
extension ClosedRange: Sequence, Collection, BidirectionalCollection, RandomAccessCollection where Bound: Strideable, Bound.Stride: SignedInteger {
  public typealias Element = Bound
  public typealias Index = Bound
  public typealias SubSequence = ClosedRange<Bound>
  public typealias Iterator = IndexingIterator<ClosedRange<Bound>>
  public var count: Int { get }
}
@frozen public struct PartialRangeFrom<Bound: Comparable> { public let lowerBound: Bound; public func contains(_ element: Bound) -> Bool; public static func ~= (pattern: PartialRangeFrom<Bound>, value: Bound) -> Bool }
extension PartialRangeFrom: Sequence where Bound: Strideable, Bound.Stride: SignedInteger {
  public typealias Element = Bound
  public struct Iterator: IteratorProtocol { public mutating func next() -> Bound? }
  public func makeIterator() -> PartialRangeFrom<Bound>.Iterator
}
@frozen public struct PartialRangeUpTo<Bound: Comparable> { public let upperBound: Bound; public func contains(_ element: Bound) -> Bool; public static func ~= (pattern: PartialRangeUpTo<Bound>, value: Bound) -> Bool }
@frozen public struct PartialRangeThrough<Bound: Comparable> { public let upperBound: Bound; public func contains(_ element: Bound) -> Bool; public static func ~= (pattern: PartialRangeThrough<Bound>, value: Bound) -> Bool }
extension Comparable {
  public static func ..< (minimum: Self, maximum: Self) -> Range<Self>
  public static func ... (minimum: Self, maximum: Self) -> ClosedRange<Self>
  public static prefix func ..< (maximum: Self) -> PartialRangeUpTo<Self>
  public static prefix func ... (maximum: Self) -> PartialRangeThrough<Self>
  public static postfix func ... (minimum: Self) -> PartialRangeFrom<Self>
}
@frozen public struct StrideTo<Element: Strideable>: Sequence { public typealias Iterator = IndexingIterator<[Element]> }
@frozen public struct StrideThrough<Element: Strideable>: Sequence { public typealias Iterator = IndexingIterator<[Element]> }
public func stride<T: Strideable>(from start: T, to end: T, by stride: T.Stride) -> StrideTo<T>
public func stride<T: Strideable>(from start: T, through end: T, by stride: T.Stride) -> StrideThrough<T>

public func ~= <T: Equatable>(a: T, b: T) -> Bool
public func === (lhs: AnyObject?, rhs: AnyObject?) -> Bool
public func !== (lhs: AnyObject?, rhs: AnyObject?) -> Bool
public func == (lhs: (), rhs: ()) -> Bool
public func != (lhs: (), rhs: ()) -> Bool
public func < (lhs: (), rhs: ()) -> Bool
public func <= (lhs: (), rhs: ()) -> Bool
public func > (lhs: (), rhs: ()) -> Bool
public func >= (lhs: (), rhs: ()) -> Bool
public func == <A: Equatable, B: Equatable>(lhs: (A, B), rhs: (A, B)) -> Bool
public func != <A: Equatable, B: Equatable>(lhs: (A, B), rhs: (A, B)) -> Bool
public func < <A: Comparable, B: Comparable>(lhs: (A, B), rhs: (A, B)) -> Bool
public func == <A: Equatable, B: Equatable, C: Equatable>(lhs: (A, B, C), rhs: (A, B, C)) -> Bool
public func < <A: Comparable, B: Comparable, C: Comparable>(lhs: (A, B, C), rhs: (A, B, C)) -> Bool

public func print(_ items: Any..., separator: String = " ", terminator: String = "\n")
public func debugPrint(_ items: Any..., separator: String = " ", terminator: String = "\n")
public func print<Target: TextOutputStream>(_ items: Any..., separator: String = " ", terminator: String = "\n", to output: inout Target)
public func readLine(strippingNewline: Bool = true) -> String?
public func min<T: Comparable>(_ x: T, _ y: T) -> T
public func min<T: Comparable>(_ x: T, _ y: T, _ z: T, _ rest: T...) -> T
public func max<T: Comparable>(_ x: T, _ y: T) -> T
public func max<T: Comparable>(_ x: T, _ y: T, _ z: T, _ rest: T...) -> T
public func swap<T>(_ a: inout T, _ b: inout T)
public func fatalError(_ message: @autoclosure () -> String = String(), file: StaticString = #file, line: UInt = #line) -> Never
public func precondition(_ condition: @autoclosure () -> Bool, _ message: @autoclosure () -> String = String(), file: StaticString = #file, line: UInt = #line)
public func preconditionFailure(_ message: @autoclosure () -> String = String(), file: StaticString = #file, line: UInt = #line) -> Never
public func assert(_ condition: @autoclosure () -> Bool, _ message: @autoclosure () -> String = String(), file: StaticString = #file, line: UInt = #line)
public func assertionFailure(_ message: @autoclosure () -> String = String(), file: StaticString = #file, line: UInt = #line)
public func type<T, Metatype>(of value: T) -> Metatype
public func repeatElement<T>(_ element: T, count n: Int) -> Repeated<T>
@frozen public struct Repeated<Element>: RandomAccessCollection { public typealias Index = Int; public typealias SubSequence = Slice<Repeated<Element>>; public typealias Iterator = IndexingIterator<Repeated<Element>>; public var count: Int { get } }
public func sequence<T>(first: T, next: (T) -> T?) -> UnfoldFirstSequence<T>
@frozen public struct UnfoldFirstSequence<Element>: Sequence, IteratorProtocol { public typealias Iterator = UnfoldFirstSequence<Element>; public mutating func next() -> Element? }
public func dump<T>(_ value: T) -> T
public func numericCast<T: BinaryInteger, U: BinaryInteger>(_ x: T) -> U
@frozen public struct StaticString: CustomStringConvertible, ExpressibleByStringLiteral { public init(stringLiteral value: String); public var description: String { get } }

@frozen public enum Result<Success, Failure: Error> {
  case success(Success)
  case failure(Failure)
  public func get() throws -> Success
  public func map<NewSuccess>(_ transform: (Success) -> NewSuccess) -> Result<NewSuccess, Failure>
  public init(catching body: () throws(Failure) -> Success)
}
`;
