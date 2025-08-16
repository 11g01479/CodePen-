
const resolutionSelect = document.getElementById('resolution');
const cameraSelect = document.getElementById('cameraSelect');
const startStopBtn = document.getElementById('startStopBtn');
const statusSpan = document.getElementById('status');
const previewVideo = document.getElementById('preview');
const resultsDiv = document.getElementById('results');
const recordedVideo = document.getElementById('recordedVideo');
const downloadVideoBtn = document.getElementById('downloadVideoBtn');
const downloadAudioBtn = document.getElementById('downloadAudioBtn');
const timerWrapper = document.getElementById('timer-wrapper');
const timerSpan = document.getElementById('timer');
const recordingIndicator = document.getElementById('recording-indicator');

let mediaRecorder = null;
let audioRecorder = null;
let recordedVideoChunks = [];
let recordedAudioChunks = [];
let stream = null;
let recordedVideoBlobUrl = null;
let recordedAudioBlobUrl = null;
let timerInterval = null;
let secondsElapsed = 0;
let clonedAudioTrack = null;

function populateResolutions() {
    // "exact"を削除して、より柔軟な制約にすることで、より多くのカメラとの互換性を確保
    const resolutions = {
        "360p": { "width": 640, "height": 360 },
        "240p": { "width": 426, "height": 240 }
    };

    resolutionSelect.innerHTML = '';
    for (const key in resolutions) {
        const option = document.createElement('option');
        option.value = key;
        option.textContent = key;
        resolutionSelect.appendChild(option);
    }
    return resolutions;
}


async function populateCameraList() {
    try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = devices.filter(device => device.kind === 'videoinput');
        
        const currentVideoTrack = stream?.getVideoTracks()[0];
        const currentDeviceId = currentVideoTrack?.getSettings().deviceId;

        cameraSelect.innerHTML = ''; // Clear existing options

        videoDevices.forEach(device => {
            const option = document.createElement('option');
            option.value = device.deviceId;
            option.textContent = device.label || `Camera ${cameraSelect.length + 1}`;
            if (device.deviceId === currentDeviceId) {
                option.selected = true;
            }
            cameraSelect.appendChild(option);
        });
        cameraSelect.disabled = videoDevices.length <= 1;
    } catch (error) {
        console.error('Error enumerating devices:', error);
    }
}


async function startCamera(resolutions, resolution, deviceId) {
    if (stream) {
        stream.getTracks().forEach(track => track.stop());
    }
    if (clonedAudioTrack) { // Stop any leftover cloned track
        clonedAudioTrack.stop();
        clonedAudioTrack = null;
    }

    const constraints = {
        audio: true,
        video: {
            ...resolutions[resolution],
            ...(deviceId && { deviceId: { exact: deviceId } }) // deviceIdは完全一致であるべき
        },
    };

    try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        previewVideo.srcObject = stream;
        statusSpan.textContent = '準備完了';
        startStopBtn.disabled = false;
        
        if (stream.getAudioTracks().length === 0) {
            console.warn("マイクが検出されなかったため、音声は録音されません。");
            downloadAudioBtn.disabled = true;
        }

        if (cameraSelect.options.length === 0) {
            await populateCameraList();
        }

    } catch (error) {
        console.error('メディアデバイスへのアクセスエラー:', error.name, error.message);
        let message = 'カメラ/マイクにアクセスできませんでした。';
        if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
            message = 'エラー: カメラとマイクへのアクセス許可が拒否されました。ブラウザの設定を確認してください。';
        } else if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
            message = 'エラー: 利用可能なカメラまたはマイクが見つかりませんでした。';
        } else if (error.name === 'OverconstrainedError' || error.name === 'ConstraintNotSatisfiedError') {
            message = 'エラー: 選択された解像度はカメラでサポートされていません。別の解像度を試してください。';
        } else if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
            message = 'エラー: カメラが他のアプリケーションで使用されているか、ハードウェアに問題がある可能性があります。';
        }
        statusSpan.textContent = message;
        alert(message);
    }
}

function startRecording() {
    if (!stream) {
        alert('カメラの準備ができていません。');
        return;
    }

    recordedVideoChunks = [];
    let videoOptions = { mimeType: 'video/webm; codecs=vp9,opus' };
    
    if (MediaRecorder.isTypeSupported('video/mp4')) {
        videoOptions = { mimeType: 'video/mp4' };
    }

    try {
        mediaRecorder = new MediaRecorder(stream, videoOptions);
    } catch (e) {
        console.error('MediaRecorderの作成中に例外が発生しました:', e);
        alert('このブラウザではMediaRecorderがサポートされていません。');
        return;
    }
    
    mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
            recordedVideoChunks.push(event.data);
        }
    };

    mediaRecorder.onstop = () => {
        const mimeType = mediaRecorder?.mimeType || 'video/webm';
        const blob = new Blob(recordedVideoChunks, { type: mimeType });
        if (recordedVideoBlobUrl) {
            URL.revokeObjectURL(recordedVideoBlobUrl);
        }
        recordedVideoBlobUrl = URL.createObjectURL(blob);
        recordedVideo.src = recordedVideoBlobUrl;
        
        resultsDiv.classList.remove('hidden');
        downloadVideoBtn.disabled = false;
        statusSpan.textContent = '録画停止。ダウンロードの準備ができました。';
    };

    // Audio Recorder Setup
    if (stream.getAudioTracks().length > 0) {
        recordedAudioChunks = [];
        // リソース競合を避けるために音声トラックをクローンする
        const originalAudioTrack = stream.getAudioTracks()[0];
        clonedAudioTrack = originalAudioTrack.clone();
        const audioStream = new MediaStream([clonedAudioTrack]);
        
        let audioOptions = { mimeType: 'audio/webm' };
        if (MediaRecorder.isTypeSupported('audio/mp4')) {
            audioOptions = { mimeType: 'audio/mp4' };
        } else if (MediaRecorder.isTypeSupported('audio/ogg; codecs=opus')) {
            audioOptions = { mimeType: 'audio/ogg; codecs=opus' };
        }
        
        try {
            audioRecorder = new MediaRecorder(audioStream, audioOptions);
            
            audioRecorder.ondataavailable = (event) => {
                if (event.data.size > 0) {
                    recordedAudioChunks.push(event.data);
                }
            };
            
            audioRecorder.onstop = () => {
                const blob = new Blob(recordedAudioChunks, { type: audioOptions.mimeType });
                if (recordedAudioBlobUrl) {
                    URL.revokeObjectURL(recordedAudioBlobUrl);
                }
                recordedAudioBlobUrl = URL.createObjectURL(blob);
                downloadAudioBtn.disabled = false;
            };

            audioRecorder.start();
        } catch (e) {
            console.error('Audio MediaRecorderの作成中に例外が発生しました:', e);
            if (clonedAudioTrack) {
                clonedAudioTrack.stop();
                clonedAudioTrack = null;
            }
            audioRecorder = null;
        }
    }


    mediaRecorder.start();
    statusSpan.textContent = '録画中...';
    startStopBtn.querySelector('.text').textContent = '録画停止';
    startStopBtn.classList.add('recording');
    recordingIndicator.classList.remove('hidden');
    
    resolutionSelect.disabled = true;
    cameraSelect.disabled = true;
    resultsDiv.classList.add('hidden');
    downloadVideoBtn.disabled = true;
    downloadAudioBtn.disabled = true;

    // Start timer
    secondsElapsed = 0;
    timerSpan.textContent = '00:00';
    timerWrapper.classList.remove('hidden');
    timerInterval = window.setInterval(() => {
        secondsElapsed++;
        const minutes = Math.floor(secondsElapsed / 60).toString().padStart(2, '0');
        const seconds = (secondsElapsed % 60).toString().padStart(2, '0');
        timerSpan.textContent = `${minutes}:${seconds}`;
    }, 1000);
}

function stopRecording() {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        mediaRecorder.stop();
    }
    if(audioRecorder && audioRecorder.state !== 'inactive') {
        audioRecorder.stop();
    }
    // クローンされたトラックを停止してリソースを解放
    if (clonedAudioTrack) {
        clonedAudioTrack.stop();
        clonedAudioTrack = null;
    }

    startStopBtn.querySelector('.text').textContent = '録画開始';
    startStopBtn.classList.remove('recording');
    recordingIndicator.classList.add('hidden');
    
    resolutionSelect.disabled = false;
    cameraSelect.disabled = cameraSelect.options.length <= 1;

    // Stop timer
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
    timerWrapper.classList.add('hidden');
}

function handleStartStopClick() {
    if ((mediaRecorder && mediaRecorder.state === 'recording') || (audioRecorder && audioRecorder.state === 'recording')) {
        stopRecording();
    } else {
        startRecording();
    }
}

function downloadVideo() {
    if (recordedVideoBlobUrl) {
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = recordedVideoBlobUrl;
        const extension = (mediaRecorder?.mimeType?.includes('mp4')) ? 'mp4' : 'webm';
        a.download = `video.${extension}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }
}

function downloadAudio() {
     if (recordedAudioBlobUrl) {
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = recordedAudioBlobUrl;
        
        let extension = 'webm';
        if (audioRecorder?.mimeType?.includes('mp4')) {
            extension = 'm4a';
        } else if (audioRecorder?.mimeType?.includes('ogg')) {
            extension = 'ogg';
        }
        a.download = `audio.${extension}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }
}

async function init() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        statusSpan.textContent = 'エラー: このブラウザはメディアデバイスをサポートしていません。';
        alert('このブラウザはビデオ録画に必要なAPIをサポートしていません。');
        startStopBtn.disabled = true;
        resolutionSelect.disabled = true;
        cameraSelect.disabled = true;
        return;
    }
    
    const resolutions = populateResolutions();

    const handleControlChange = () => {
        const resolution = resolutionSelect.value;
        const deviceId = cameraSelect.value;
        startCamera(resolutions, resolution, deviceId);
    };

    resolutionSelect.addEventListener('change', handleControlChange);
    cameraSelect.addEventListener('change', handleControlChange);
    startStopBtn.addEventListener('click', handleStartStopClick);
    downloadVideoBtn.addEventListener('click', downloadVideo);
    downloadAudioBtn.addEventListener('click', downloadAudio);

    startStopBtn.disabled = true;
    downloadVideoBtn.disabled = true;
    downloadAudioBtn.disabled = true;
    cameraSelect.disabled = true;
    
    await startCamera(resolutions, resolutionSelect.value);
}

init();
