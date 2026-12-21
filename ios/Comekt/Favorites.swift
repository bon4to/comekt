import MediaPlayer

/// Favorites (the star) in the Music app.
///
/// shortcut: iOS has no public favorite API without the paid developer program, so this drives
/// MediaPlayer's private `MPModelLibraryFavoriteEntityChangeRequest`, which the Music app uses
/// since iOS 17.1. An iOS update can change it; every step checks first and reports an error
/// instead of crashing. Re-test on a device after each major iOS update.
enum Favorites {
    /// `likedState` of a favorited song in the media library.
    static let favoritedState = 2

    private static let queue = OperationQueue()

    static func isFavorite(_ item: MPMediaItem) -> Bool {
        (item.value(forProperty: "likedState") as? NSNumber)?.intValue == favoritedState
    }

    /// Calls `completion` with nil on success, or with what went wrong.
    static func set(_ item: MPMediaItem, favorite: Bool, completion: @escaping (String?) -> Void) {
        let names = actionNames()
        // pick the action by name: a wrong guess could dislike the song instead
        let undo = ["un", "remove", "undo", "clear"]
        guard let action = names.firstIndex(where: { name in
            let n = name.lowercased()
            return n.contains("favorite") && undo.contains { n.contains($0) } != favorite
        }) else { return completion("no favorite action in this iOS (\(names))") }

        guard let requestClass = NSClassFromString("MPModelLibraryFavoriteEntityChangeRequest") as? NSObject.Type,
              let actionClass = NSClassFromString("MPModelLibraryFavoriteEntityRequestAction") as? NSObject.Type,
              let propertySetClass = NSClassFromString("MPPropertySet") as? NSObject.Type,
              class_getInstanceVariable(actionClass, "_changeRequestAction") != nil,
              let empty = call(propertySetClass, "emptyPropertySet"),
              let properties = call(propertySetClass, "propertySetWithRelationships:",
                                    ["MPModelRelationshipGenericSong": empty]),
              let model = call(item, "genericModelObjectWithRequestedProperties:", properties)
        else { return completion("this iOS has no favorite request") }

        let request = requestClass.init()
        let requestAction = actionClass.init()
        requestAction.setValue(action, forKey: "changeRequestAction") // read-only property, set through its ivar
        for (key, value) in [("modelObject", model), ("requestAction", requestAction)] {
            guard request.responds(to: NSSelectorFromString("set\(key.prefix(1).uppercased())\(key.dropFirst()):")) else {
                return completion("favorite request has no \(key)")
            }
            request.setValue(value, forKey: key)
        }
        if let identity = NSClassFromString("ICUserIdentity").flatMap({ call($0, "activeAccount") }),
           request.responds(to: NSSelectorFromString("setUserIdentity:")) {
            request.setValue(identity, forKey: "userIdentity")
        }

        let handler: @convention(block) (NSError?) -> Void = { error in
            guard let error else { return completion(nil) }
            let detail = error.userInfo[NSDebugDescriptionErrorKey] as? String ?? error.localizedDescription
            if detail.contains("already") { return completion(nil) } // already in the requested state
            completion("\(error.domain) \(error.code): \(detail)")
        }
        let newOperation = NSSelectorFromString("newOperationWithResponseHandler:")
        guard request.responds(to: newOperation),
              let operation = request.perform(newOperation, with: unsafeBitCast(handler, to: AnyObject.self))?
                  .takeRetainedValue() as? Operation // "new" methods return an owned object
        else { return completion("favorite request made no operation") }
        queue.addOperation(operation)
    }

    /// Names of the private change actions, indexed by their raw value.
    private static func actionNames() -> [String] {
        guard let symbol = dlsym(UnsafeMutableRawPointer(bitPattern: -2), /* RTLD_DEFAULT */ "MPNSStringForFavoriteEntityChangeRequestAction") else { return [] }
        let name = unsafeBitCast(symbol, to: (@convention(c) (UInt) -> Unmanaged<NSString>).self)
        return (0..<4).map { name($0).takeUnretainedValue() as String }
    }

    /// Sends a message only if the object answers it, so a missing private method can't crash the app.
    private static func call(_ target: AnyObject, _ selector: String, _ argument: Any? = nil) -> AnyObject? {
        let sel = NSSelectorFromString(selector)
        guard target.responds(to: sel) else { return nil }
        let result = argument == nil ? target.perform(sel) : target.perform(sel, with: argument)
        return result?.takeUnretainedValue()
    }
}
