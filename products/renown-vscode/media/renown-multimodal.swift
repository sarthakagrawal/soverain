import AVFoundation
import CoreImage
import Darwin
import Foundation
import Speech
import Vision

typealias FeatureFrame = [Double]

private let outputLock = NSLock()
// {<External dictation owns speech and the microphone. Renown supplies camera signs and native rag edits without transcribing the same utterance twice. ^invariant ^fluid-voice ^dictation>}
private let externalDictation = CommandLine.arguments.contains("--external-dictation")

private func emit(_ value: [String: Any]) {
    guard JSONSerialization.isValidJSONObject(value),
          let data = try? JSONSerialization.data(withJSONObject: value) else { return }
    outputLock.lock()
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data([0x0a]))
    outputLock.unlock()
}

private func frameDistance(_ lhs: FeatureFrame, _ rhs: FeatureFrame) -> Double {
    guard lhs.count == rhs.count, !lhs.isEmpty else { return .infinity }
    return zip(lhs, rhs).reduce(0.0) { $0 + abs($1.0 - $1.1) } / Double(lhs.count)
}

private func resample(_ frames: [FeatureFrame], count: Int) -> [FeatureFrame] {
    guard !frames.isEmpty, count > 0 else { return [] }
    if frames.count == 1 { return Array(repeating: frames[0], count: count) }
    return (0..<count).map { index in
        let position = Double(index) * Double(frames.count - 1) / Double(max(1, count - 1))
        let lower = Int(floor(position))
        let upper = min(frames.count - 1, lower + 1)
        let mix = position - Double(lower)
        return zip(frames[lower], frames[upper]).map { $0 + ($1 - $0) * mix }
    }
}

private func captureQuality(_ frames: [FeatureFrame]) -> Double {
    guard !frames.isEmpty else { return 0 }
    let visible = frames.filter { frame in
        let left = frame.count > 42 ? frame[42] : 0
        let right = frame.count > 85 ? frame[85] : 0
        return max(left, right) > 0.5
    }.count
    let duration = min(1, Double(frames.count) / 18.0)
    return duration * Double(visible) / Double(frames.count)
}

private final class MediaWriter {
    let url: URL
    private let writer: AVAssetWriter
    private let video: AVAssetWriterInput
    private let audio: AVAssetWriterInput
    private var startedAt: CMTime?
    private var finished = false

    init?(url: URL) {
        self.url = url
        do {
            writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
        } catch {
            emit(["type": "error", "message": "Could not create recording \(url.lastPathComponent): \(error.localizedDescription)"])
            return nil
        }
        video = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: 1280,
            AVVideoHeightKey: 720,
            AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 4_000_000],
        ])
        audio = AVAssetWriterInput(mediaType: .audio, outputSettings: [
            AVFormatIDKey: kAudioFormatMPEG4AAC,
            AVSampleRateKey: 44_100,
            AVNumberOfChannelsKey: 1,
            AVEncoderBitRateKey: 96_000,
        ])
        video.expectsMediaDataInRealTime = true
        audio.expectsMediaDataInRealTime = true
        if writer.canAdd(video) { writer.add(video) }
        if !externalDictation, writer.canAdd(audio) { writer.add(audio) }
    }

    func append(_ sample: CMSampleBuffer, mediaType: AVMediaType) {
        guard !finished, CMSampleBufferDataIsReady(sample) else { return }
        let timestamp = CMSampleBufferGetPresentationTimeStamp(sample)
        if startedAt == nil {
            guard writer.startWriting() else { return }
            writer.startSession(atSourceTime: timestamp)
            startedAt = timestamp
        }
        if mediaType == .video, video.isReadyForMoreMediaData { video.append(sample) }
        if mediaType == .audio, audio.isReadyForMoreMediaData { audio.append(sample) }
    }

    func finish(_ completion: @escaping (URL, Bool) -> Void) {
        guard !finished else { return }
        finished = true
        video.markAsFinished()
        if !externalDictation { audio.markAsFinished() }
        guard startedAt != nil else {
            writer.cancelWriting()
            try? FileManager.default.removeItem(at: url)
            completion(url, false)
            return
        }
        writer.finishWriting { [writer, url] in completion(url, writer.status == .completed) }
    }
}

private struct BufferedSample {
    let sample: CMSampleBuffer
    let mediaType: AVMediaType
    let uptime: TimeInterval
}

private struct GestureCapture {
    let eventId: String
    var kind: String
    var rag: String?
    var take: Int?
    var frames: [FeatureFrame]
    let writer: MediaWriter
    var finishAfter: TimeInterval?
}

private enum TeachingState {
    case idle
    case waiting(rag: String, take: Int)
    case recording(rag: String, take: Int)
    case processing
}

private final class RenownMultimodalHelper: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, AVCaptureAudioDataOutputSampleBufferDelegate {
    private let speechRecognizer = SFSpeechRecognizer(locale: Locale.current)
    private var speechRequest: SFSpeechAudioBufferRecognitionRequest?
    private var speechTask: SFSpeechRecognitionTask?
    private var speechSegment = 0
    private var speechEnabled = false

    private let captureSession = AVCaptureSession()
    private let captureQueue = DispatchQueue(label: "dev.soverain.renown-multimodal.capture")
    private let videoOutput = AVCaptureVideoDataOutput()
    private let audioOutput = AVCaptureAudioDataOutput()
    private let handRequest = VNDetectHumanHandPoseRequest()
    private let bodyRequest = VNDetectHumanBodyPoseRequest()
    private let faceRequest = VNDetectFaceLandmarksRequest()
    private let imageContext = CIContext(options: [.useSoftwareRenderer: false])
    private var lastVisionAt: TimeInterval = 0
    private var lastPreviewAt: TimeInterval = 0
    private var lastCapacityCheckAt: TimeInterval = 0
    private var lowStorageWarned = false

    private var sessionDirectory: URL?
    private var sessionId: String?
    private var sessionWriter: MediaWriter?
    private var sessionChunk = 0
    private var sessionChunkStartedAt: TimeInterval = 0
    private var sampleBuffer: [BufferedSample] = []
    private var gesture: GestureCapture?
    private var teachingSnap: GestureCapture?
    private var teaching: TeachingState = .idle
    private var lastFeatureFrame: FeatureFrame?
    private var motionFrames = 0
    private var stillFrames = 0

    private var snapWideAt: TimeInterval = 0
    private var snapContactAt: TimeInterval?
    private var lastSnapAt: TimeInterval = 0
    private var running = true
    private var stopping = false
    private var pendingWriterFinishes = 0

    override init() {
        super.init()
        handRequest.maximumHandCount = 2
    }

    func start() {
        let group = DispatchGroup()
        var speechAuthorized = false
        var microphoneAuthorized = false
        var cameraAuthorized = false
        if !externalDictation {
            group.enter()
            SFSpeechRecognizer.requestAuthorization { status in speechAuthorized = status == .authorized; group.leave() }
            group.enter()
            AVCaptureDevice.requestAccess(for: .audio) { microphoneAuthorized = $0; group.leave() }
        }
        group.enter()
        AVCaptureDevice.requestAccess(for: .video) { cameraAuthorized = $0; group.leave() }
        group.notify(queue: .main) { [weak self] in
            guard let self else { return }
            self.speechEnabled = !externalDictation && speechAuthorized && microphoneAuthorized && self.speechRecognizer?.supportsOnDeviceRecognition == true
            if !externalDictation && (!speechAuthorized || !microphoneAuthorized) {
                emit(["type": "error", "message": "Microphone or speech-recognition permission was not granted; camera recording can still run."])
            }
            guard cameraAuthorized || microphoneAuthorized else {
                emit(["type": "error", "message": externalDictation ? "Camera permission is required for signs. Fluid Voice remains separate." : "No camera or microphone permission was granted."])
                fflush(stdout)
                exit(2)
            }
            guard self.configureCapture(camera: cameraAuthorized, microphone: microphoneAuthorized) else { fflush(stdout); exit(3) }
            self.captureQueue.async { self.captureSession.startRunning() }
            if self.speechEnabled { self.beginSpeechSegment() }
            emit(["type": "ready", "message": externalDictation ? "Sign camera ready. Dictate with Fluid Voice; Renown adds your rags." : "Camera, local dictation, ASL capture, and snap input are ready."])
        }
    }

    private func configureCapture(camera: Bool, microphone: Bool) -> Bool {
        do {
            captureSession.beginConfiguration()
            captureSession.sessionPreset = .hd1280x720
            if camera, let device = AVCaptureDevice.default(for: .video) {
                let input = try AVCaptureDeviceInput(device: device)
                if captureSession.canAddInput(input) { captureSession.addInput(input) }
                videoOutput.alwaysDiscardsLateVideoFrames = false
                videoOutput.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
                videoOutput.setSampleBufferDelegate(self, queue: captureQueue)
                if captureSession.canAddOutput(videoOutput) { captureSession.addOutput(videoOutput) }
            }
            if microphone, let device = AVCaptureDevice.default(for: .audio) {
                let input = try AVCaptureDeviceInput(device: device)
                if captureSession.canAddInput(input) { captureSession.addInput(input) }
                audioOutput.setSampleBufferDelegate(self, queue: captureQueue)
                if captureSession.canAddOutput(audioOutput) { captureSession.addOutput(audioOutput) }
            }
            captureSession.commitConfiguration()
            return true
        } catch {
            captureSession.commitConfiguration()
            emit(["type": "error", "message": "Capture could not start: \(error.localizedDescription)"])
            return false
        }
    }

    private func beginSpeechSegment() {
        guard speechEnabled, running, let speechRecognizer else { return }
        speechTask?.cancel()
        speechSegment += 1
        let segment = speechSegment
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.requiresOnDeviceRecognition = true
        request.taskHint = .dictation
        request.addsPunctuation = true
        speechRequest = request
        speechTask = speechRecognizer.recognitionTask(with: request) { [weak self] result, error in
            guard let self, self.speechSegment == segment else { return }
            if let result {
                emit(["type": "speech", "segment": segment, "text": result.bestTranscription.formattedString, "final": result.isFinal])
                if result.isFinal { DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { if self.speechSegment == segment { self.beginSpeechSegment() } } }
            } else if let error {
                emit(["type": "status", "message": "Dictation restarted after: \(error.localizedDescription)"])
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { if self.speechSegment == segment { self.beginSpeechSegment() } }
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 50) { [weak self] in
            if self?.speechSegment == segment { self?.beginSpeechSegment() }
        }
    }

    private func resetSpeech() {
        DispatchQueue.main.async { [weak self] in self?.beginSpeechSegment() }
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sample: CMSampleBuffer, from connection: AVCaptureConnection) {
        let mediaType: AVMediaType = output === videoOutput ? .video : .audio
        let now = ProcessInfo.processInfo.systemUptime
        if mediaType == .audio {
            appendSpeech(sample)
        }
        record(sample, mediaType: mediaType, now: now)
        guard mediaType == .video, now - lastVisionAt >= 1.0 / 15.0 else { return }
        lastVisionAt = now
        if now - lastPreviewAt >= 0.2 { lastPreviewAt = now; preview(sample) }
        analyze(sample, now: now)
    }

    private func appendSpeech(_ sample: CMSampleBuffer) {
        guard let request = speechRequest else { return }
        if #available(macOS 26.0, *) {
            request.appendAudioSampleBuffer(sample)
            return
        }
        guard let description = CMSampleBufferGetFormatDescription(sample) else { return }
        let format = AVAudioFormat(cmAudioFormatDescription: description)
        let frameCount = AVAudioFrameCount(CMSampleBufferGetNumSamples(sample))
        guard frameCount > 0, let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frameCount) else { return }
        buffer.frameLength = frameCount
        let status = CMSampleBufferCopyPCMDataIntoAudioBufferList(sample, at: 0, frameCount: Int32(frameCount), into: buffer.mutableAudioBufferList)
        if status == noErr { request.append(buffer) }
    }

    private func record(_ sample: CMSampleBuffer, mediaType: AVMediaType, now: TimeInterval) {
        if now - lastCapacityCheckAt >= 5 {
            lastCapacityCheckAt = now
            checkStorageCapacity()
        }
        if sessionWriter != nil, now - sessionChunkStartedAt >= 300 { rotateSessionChunk(now: now) }
        sessionWriter?.append(sample, mediaType: mediaType)
        gesture?.writer.append(sample, mediaType: mediaType)
        teachingSnap?.writer.append(sample, mediaType: mediaType)
        sampleBuffer.append(BufferedSample(sample: sample, mediaType: mediaType, uptime: now))
        sampleBuffer.removeAll { now - $0.uptime > 0.55 }
        if let finish = gesture?.finishAfter, now >= finish { finishGesture() }
        if let finish = teachingSnap?.finishAfter, now >= finish { finishTeachingSnap() }
    }

    private func checkStorageCapacity() {
        guard let directory = sessionDirectory,
              let values = try? directory.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]),
              let available = values.volumeAvailableCapacityForImportantUsage else { return }
        if available < 6 * 1024 * 1024 * 1024, !lowStorageWarned {
            lowStorageWarned = true
            emit(["type": "status", "message": "Recording storage is running low; Renown will stop safely at the 5 GB reserve."])
        }
        if available < 5 * 1024 * 1024 * 1024, running {
            emit(["type": "error", "message": "Recording stopped before storage fell below the protected 5 GB reserve."])
            captureQueue.async { [weak self] in self?.stop() }
        }
    }

    private func preview(_ sample: CMSampleBuffer) {
        guard let pixels = CMSampleBufferGetImageBuffer(sample) else { return }
        let image = CIImage(cvPixelBuffer: pixels)
        guard let data = imageContext.jpegRepresentation(of: image, colorSpace: CGColorSpaceCreateDeviceRGB(), options: [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: 0.55]) else { return }
        emit(["type": "preview", "jpegBase64": data.base64EncodedString()])
    }

    private func analyze(_ sample: CMSampleBuffer, now: TimeInterval) {
        do {
            let handler = VNImageRequestHandler(cmSampleBuffer: sample, orientation: .up, options: [:])
            try handler.perform([handRequest, bodyRequest, faceRequest])
            let hands = handRequest.results ?? []
            let frame = featureFrame(hands: hands, body: bodyRequest.results?.first, face: faceRequest.results?.first)
            guard !frame.isEmpty else { missingGestureFrame(); return }
            let snapped = recognizeSnap(hands: hands, now: now)
            process(frame: frame, now: now, snapped: snapped)
        } catch {
            // Vision may drop a frame under load; full media continues recording.
        }
    }

    private let handJoints: [VNHumanHandPoseObservation.JointName] = [
        .wrist, .thumbCMC, .thumbMP, .thumbIP, .thumbTip,
        .indexMCP, .indexPIP, .indexDIP, .indexTip,
        .middleMCP, .middlePIP, .middleDIP, .middleTip,
        .ringMCP, .ringPIP, .ringDIP, .ringTip,
        .littleMCP, .littlePIP, .littleDIP, .littleTip,
    ]

    private func normalizedHand(_ observation: VNHumanHandPoseObservation) -> FeatureFrame? {
        guard let points = try? observation.recognizedPoints(.all),
              let wrist = points[.wrist], let middle = points[.middleMCP],
              wrist.confidence >= 0.25, middle.confidence >= 0.25 else { return nil }
        let scale = hypot(Double(middle.location.x - wrist.location.x), Double(middle.location.y - wrist.location.y))
        guard scale > 0.02 else { return nil }
        return handJoints.flatMap { joint -> [Double] in
            guard let point = points[joint], point.confidence >= 0.15 else { return [0, 0] }
            return [Double(point.location.x - wrist.location.x) / scale, Double(point.location.y - wrist.location.y) / scale]
        }
    }

    private func featureFrame(hands: [VNHumanHandPoseObservation], body: VNHumanBodyPoseObservation?, face: VNFaceObservation?) -> FeatureFrame {
        let ordered = hands.compactMap { observation -> (Double, FeatureFrame)? in
            guard let frame = normalizedHand(observation), let wrist = try? observation.recognizedPoint(.wrist) else { return nil }
            return (Double(wrist.location.x), frame)
        }.sorted { $0.0 < $1.0 }
        var result: FeatureFrame = []
        for index in 0..<2 {
            if index < ordered.count { result.append(contentsOf: ordered[index].1); result.append(1) }
            else { result.append(contentsOf: Array(repeating: 0, count: 42)); result.append(0) }
        }
        let bodyJoints: [VNHumanBodyPoseObservation.JointName] = [.nose, .leftShoulder, .rightShoulder, .leftElbow, .rightElbow, .leftWrist, .rightWrist]
        let bodyPoints = try? body?.recognizedPoints(.all)
        let leftShoulder = bodyPoints?[.leftShoulder]?.location ?? .zero
        let rightShoulder = bodyPoints?[.rightShoulder]?.location ?? .zero
        let center = CGPoint(x: (leftShoulder.x + rightShoulder.x) / 2, y: (leftShoulder.y + rightShoulder.y) / 2)
        let scale = max(0.02, hypot(leftShoulder.x - rightShoulder.x, leftShoulder.y - rightShoulder.y))
        for joint in bodyJoints {
            guard let point = bodyPoints?[joint], point.confidence >= 0.15 else { result.append(contentsOf: [0, 0]); continue }
            result.append(Double((point.location.x - center.x) / scale))
            result.append(Double((point.location.y - center.y) / scale))
        }
        if let face, let landmarks = face.landmarks {
            let regions = [landmarks.leftEye, landmarks.rightEye, landmarks.leftEyebrow, landmarks.rightEyebrow, landmarks.outerLips]
            for region in regions {
                let points = region?.normalizedPoints ?? []
                let x = points.isEmpty ? 0 : points.reduce(0.0) { $0 + Double($1.x) } / Double(points.count)
                let y = points.isEmpty ? 0 : points.reduce(0.0) { $0 + Double($1.y) } / Double(points.count)
                result.append(contentsOf: [x, y])
            }
            result.append(contentsOf: [Double(face.boundingBox.width), Double(face.boundingBox.height), 1, 1])
        } else {
            result.append(contentsOf: Array(repeating: 0, count: 14))
        }
        return result
    }

    private func recognizeSnap(hands: [VNHumanHandPoseObservation], now: TimeInterval) -> Bool {
        for hand in hands {
            guard let points = try? hand.recognizedPoints(.all), let thumb = points[.thumbTip], let middle = points[.middleTip] else { continue }
            let distance = hypot(thumb.location.x - middle.location.x, thumb.location.y - middle.location.y)
            if distance > 0.11 { snapWideAt = now }
            if snapContactAt == nil, distance < 0.035, now - snapWideAt < 0.5 { snapContactAt = now; continue }
            if let contact = snapContactAt, distance > 0.085, now - contact < 0.5, now - lastSnapAt > 0.8 {
                snapContactAt = nil
                lastSnapAt = now
                return true
            }
            if let contact = snapContactAt, now - contact >= 0.5 { snapContactAt = nil }
        }
        return false
    }

    private func process(frame: FeatureFrame, now: TimeInterval, snapped: Bool) {
        if teachingSnap != nil { teachingSnap?.frames.append(frame) }
        if snapped {
            switch teaching {
            case .waiting(let rag, let take):
                startTeachingSnap(frame: frame, now: now)
                startGesture(kind: "teaching", rag: rag, take: take, includePreRoll: false)
                teaching = .recording(rag: rag, take: take)
                emit(["type": "teaching-state", "state": "recording", "rag": rag, "take": take, "message": "Recording ^\(rag); snap again to save this take."])
            case .recording:
                startTeachingSnap(frame: frame, now: now)
                finishGesture()
                teaching = .processing
                emit(["type": "teaching-state", "state": "processing", "rag": "", "take": 0, "message": "Checking the recorded sign…"])
            case .processing:
                break
            case .idle:
                if gesture == nil { startGesture(kind: "snap", includePreRoll: true) }
                gesture?.kind = "snap"
                gesture?.frames.append(frame)
                gesture?.finishAfter = now + 0.30
                emit(["type": "snap", "eventId": gesture?.eventId ?? UUID().uuidString])
            }
            lastFeatureFrame = frame
            return
        }

        if case .recording = teaching { gesture?.frames.append(frame); lastFeatureFrame = frame; return }
        if case .waiting = teaching { lastFeatureFrame = frame; return }
        if case .processing = teaching { lastFeatureFrame = frame; return }

        let distance = lastFeatureFrame.map { frameDistance($0, frame) } ?? 0
        lastFeatureFrame = frame
        if distance > 0.022 { motionFrames += 1; stillFrames = 0 }
        else { stillFrames += 1; motionFrames = 0 }
        if gesture == nil, motionFrames >= 2 {
            startGesture(kind: "sign", includePreRoll: true)
            gesture?.frames.append(frame)
        } else if gesture != nil, gesture?.kind == "sign" {
            gesture?.frames.append(frame)
            if stillFrames >= 5 { gesture?.finishAfter = now + 0.30 }
        }
    }

    private func missingGestureFrame() {
        if gesture?.kind == "sign" { gesture?.finishAfter = ProcessInfo.processInfo.systemUptime + 0.30 }
        lastFeatureFrame = nil
        motionFrames = 0
        stillFrames = 0
    }

    private func startGesture(kind: String, rag: String? = nil, take: Int? = nil, includePreRoll: Bool) {
        guard gesture == nil, let directory = sessionDirectory else { return }
        let eventId = UUID().uuidString.lowercased()
        let url = directory.appendingPathComponent("clips/\(eventId).mp4")
        guard let writer = MediaWriter(url: url) else { return }
        gesture = GestureCapture(eventId: eventId, kind: kind, rag: rag, take: take, frames: [], writer: writer, finishAfter: nil)
        if includePreRoll { for buffered in sampleBuffer { writer.append(buffered.sample, mediaType: buffered.mediaType) } }
        if kind == "sign" { emit(["type": "sign-start", "eventId": eventId]) }
    }

    private func startTeachingSnap(frame: FeatureFrame, now: TimeInterval) {
        guard teachingSnap == nil, let directory = sessionDirectory else { return }
        let eventId = UUID().uuidString.lowercased()
        let url = directory.appendingPathComponent("clips/\(eventId).mp4")
        guard let writer = MediaWriter(url: url) else { return }
        teachingSnap = GestureCapture(eventId: eventId, kind: "snap", rag: nil, take: nil, frames: [frame], writer: writer, finishAfter: now + 0.30)
        for buffered in sampleBuffer { writer.append(buffered.sample, mediaType: buffered.mediaType) }
    }

    private func finishGesture() {
        guard let finished = gesture else { return }
        gesture = nil
        let sampled = resample(finished.frames, count: 18)
        pendingWriterFinishes += 1
        finished.writer.finish { url, okay in
            var event: [String: Any] = [
                "type": "sign-segment",
                "eventId": finished.eventId,
                "kind": finished.kind,
                "mediaPath": okay ? url.path : "",
                "features": sampled,
                "quality": captureQuality(finished.frames),
            ]
            if let rag = finished.rag { event["rag"] = rag }
            if let take = finished.take { event["take"] = take }
            emit(event)
            self.captureQueue.async {
                self.pendingWriterFinishes -= 1
                self.completeStopIfReady()
            }
        }
    }

    private func finishTeachingSnap() {
        guard let finished = teachingSnap else { return }
        teachingSnap = nil
        let sampled = resample(finished.frames, count: 18)
        pendingWriterFinishes += 1
        finished.writer.finish { url, okay in
            emit([
                "type": "sign-segment",
                "eventId": finished.eventId,
                "kind": "snap",
                "mediaPath": okay ? url.path : "",
                "features": sampled,
                "quality": captureQuality(finished.frames),
            ])
            self.captureQueue.async {
                self.pendingWriterFinishes -= 1
                self.completeStopIfReady()
            }
        }
    }

    private func startSession(id: String, directory: String) {
        let root = URL(fileURLWithPath: directory, isDirectory: true)
        try? FileManager.default.createDirectory(at: root.appendingPathComponent("capture"), withIntermediateDirectories: true)
        try? FileManager.default.createDirectory(at: root.appendingPathComponent("clips"), withIntermediateDirectories: true)
        sessionId = id
        sessionDirectory = root
        sessionChunk = 0
        rotateSessionChunk(now: ProcessInfo.processInfo.systemUptime)
        emit(["type": "session-started", "sessionId": id])
    }

    private func rotateSessionChunk(now: TimeInterval) {
        if let old = sessionWriter {
            sessionWriter = nil
            finishSessionWriter(old)
        }
        guard let directory = sessionDirectory else { return }
        sessionChunk += 1
        let url = directory.appendingPathComponent(String(format: "capture/session-%05d.mp4", sessionChunk))
        sessionWriter = MediaWriter(url: url)
        sessionChunkStartedAt = now
    }

    private func finishSessionWriter(_ writer: MediaWriter) {
        pendingWriterFinishes += 1
        writer.finish { url, okay in
            if okay { emit(["type": "media", "kind": "session-chunk", "mediaPath": url.path]) }
            self.captureQueue.async {
                self.pendingWriterFinishes -= 1
                self.completeStopIfReady()
            }
        }
    }

    func handle(command: [String: Any]) {
        guard let name = command["command"] as? String else { return }
        captureQueue.async { [weak self] in
            guard let self else { return }
            switch name {
            case "stop": self.stop()
            case "reset-speech": self.resetSpeech()
            case "start-session":
                if let id = command["sessionId"] as? String, let directory = command["directory"] as? String { self.startSession(id: id, directory: directory) }
            case "begin-teaching":
                if let rag = command["rag"] as? String {
                    let take = command["take"] as? Int ?? 1
                    self.finishGesture()
                    self.teaching = .waiting(rag: rag, take: take)
                    emit(["type": "teaching-state", "state": "waiting", "rag": rag, "take": take, "message": "Record a take, sign ^\(rag), then save the take. Snaps also work."])
                }
            case "teaching-boundary":
                // {<Teaching a sign must not depend on first recognizing a snap. The button invokes the same take boundary without emitting a prose delimiter. ^invariant ^sign-teaching>}
                switch self.teaching {
                case .waiting(let rag, let take):
                    guard let frame = self.lastFeatureFrame else {
                        emit(["type": "error", "message": "Place your hands in the camera view before recording a take."])
                        return
                    }
                    self.startGesture(kind: "teaching", rag: rag, take: take, includePreRoll: false)
                    guard self.gesture?.kind == "teaching" else { return }
                    self.gesture?.frames.append(frame)
                    self.teaching = .recording(rag: rag, take: take)
                    emit(["type": "teaching-state", "state": "recording", "rag": rag, "take": take, "message": "Recording ^\(rag). Save the take when your sign is complete."])
                case .recording(let rag, let take):
                    self.finishGesture()
                    self.teaching = .processing
                    emit(["type": "teaching-state", "state": "processing", "rag": rag, "take": take, "message": "Checking the recorded sign…"])
                case .idle, .processing: break
                }
            case "cancel-teaching": self.teaching = .idle; self.finishGesture()
            default: break
            }
        }
    }

    func stop() {
        guard running else { return }
        running = false
        stopping = true
        speechRequest?.endAudio()
        speechTask?.cancel()
        speechRequest = nil
        speechTask = nil
        finishGesture()
        finishTeachingSnap()
        let writer = sessionWriter
        sessionWriter = nil
        if captureSession.isRunning { captureSession.stopRunning() }
        if let writer { finishSessionWriter(writer) }
        completeStopIfReady()
    }

    private func completeStopIfReady() {
        guard stopping, pendingWriterFinishes == 0 else { return }
        stopping = false
        emit(["type": "session-stopped"])
        fflush(stdout)
        exit(0)
    }
}

private func selfTest() -> Never {
    let still = Array(repeating: 0.0, count: 114)
    let moved = Array(repeating: 1.0, count: 114)
    let sampled = resample([still, moved], count: 18)
    let okay = frameDistance(still, still) == 0 && frameDistance(still, moved) == 1 && sampled.count == 18 && sampled.allSatisfy { $0.count == 114 }
    emit(["ok": okay, "featureWidth": 114, "sampled": sampled.count])
    exit(okay ? 0 : 1)
}

if CommandLine.arguments.contains("--self-test") { selfTest() }

private let helper = RenownMultimodalHelper()
helper.start()
DispatchQueue.global(qos: .userInitiated).async {
    while let line = readLine() {
        guard let data = line.data(using: .utf8),
              let command = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { continue }
        helper.handle(command: command)
    }
}
RunLoop.main.run()
