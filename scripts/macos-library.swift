import AppKit
import Foundation

enum LibraryError: Error {
    case invalidArguments
    case missingDirectory
}

func directory(_ path: String) throws -> URL {
    let url = URL(fileURLWithPath: path, isDirectory: true).resolvingSymlinksInPath()
    let values = try url.resourceValues(forKeys: [.isDirectoryKey, .isReadableKey])
    guard values.isDirectory == true, values.isReadable == true else { throw LibraryError.missingDirectory }
    return url
}

func remember(_ directory: URL, in bookmark: URL) throws {
    let data = try directory.bookmarkData(options: .suitableForBookmarkFile)
    try data.write(to: bookmark, options: .atomic)
}

let arguments = Array(CommandLine.arguments.dropFirst())
do {
    switch arguments.first {
    case "remember" where arguments.count == 3:
        try remember(directory(arguments[2]), in: URL(fileURLWithPath: arguments[1]))
    case "resolve" where arguments.count == 2:
        let bookmark = URL(fileURLWithPath: arguments[1])
        var stale = false
        let url = try URL(resolvingBookmarkData: Data(contentsOf: bookmark), options: [.withoutUI, .withoutMounting], bookmarkDataIsStale: &stale)
        let resolved = try directory(url.path)
        if stale { try remember(resolved, in: bookmark) }
        print(resolved.path)
    case "choose" where arguments.count == 2:
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        app.activate(ignoringOtherApps: true)
        let picker = NSOpenPanel()
        picker.title = "选择 MedReader 文献文件夹"
        picker.prompt = "选择文件夹"
        picker.canChooseFiles = false
        picker.canChooseDirectories = true
        picker.allowsMultipleSelection = false
        picker.directoryURL = FileManager.default.urls(for: .desktopDirectory, in: .userDomainMask).first
        if picker.runModal() == .OK, let url = picker.url {
            let selected = try directory(url.path)
            try remember(selected, in: URL(fileURLWithPath: arguments[1]))
            print(selected.path)
        }
    case "trash" where arguments.count == 2:
        try FileManager.default.trashItem(at: URL(fileURLWithPath: arguments[1]), resultingItemURL: nil)
    default:
        throw LibraryError.invalidArguments
    }
} catch {
    FileHandle.standardError.write(Data("\(error)\n".utf8))
    exit(1)
}
