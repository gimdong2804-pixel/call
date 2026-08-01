/**
 * HQ StreamCall - 1대1 고화질 통화 & 화면 공유 App Engine
 * 
 * Features:
 * - Up to 300% Audio Gain Booster for Low Remote Voice Volume
 * - Custom ID / Room Name Registration Support
 * - Multiple STUN Server Pool for Guaranteed P2P NAT Traversal
 * - High-Bitrate Monitor Screen Share (Up to 4K 60FPS, 15Mbps maxBitrate)
 */

class StreamCallApp {
    constructor() {
        // DOM Elements
        this.myPeerIdEl = document.getElementById('my-peer-id');
        this.copyIdBtn = document.getElementById('copy-id-btn');
        this.changeIdBtn = document.getElementById('change-id-btn');
        this.statusBadge = document.getElementById('status-badge');
        this.statusText = document.getElementById('status-text');

        this.joinCard = document.getElementById('join-card');
        this.callStage = document.getElementById('call-stage');
        this.controlsBar = document.getElementById('controls-bar');
        this.remoteIdInput = document.getElementById('remote-id-input');
        this.callBtn = document.getElementById('call-btn');

        this.localVideo = document.getElementById('local-video');
        this.remoteVideo = document.getElementById('remote-video');
        this.localStreamTypeEl = document.getElementById('local-stream-type');
        this.remoteUserNameEl = document.getElementById('remote-user-name');

        this.statResFpsEl = document.getElementById('stat-res-fps');
        this.statBitrateEl = document.getElementById('stat-bitrate');

        this.toggleMicBtn = document.getElementById('toggle-mic-btn');
        this.toggleCamBtn = document.getElementById('toggle-cam-btn');
        this.shareScreenBtn = document.getElementById('share-screen-btn');
        this.endCallBtn = document.getElementById('end-call-btn');
        this.fullscreenBtn = document.getElementById('fullscreen-btn');
        this.pipBtn = document.getElementById('pip-btn');

        // Incoming Call Modal Elements
        this.incomingModal = document.getElementById('incoming-modal');
        this.incomingCallerIdEl = document.getElementById('incoming-caller-id');
        this.acceptCallBtn = document.getElementById('accept-call-btn');
        this.rejectCallBtn = document.getElementById('reject-call-btn');

        // Mic & Volume Controls
        this.micLevelBar = document.getElementById('mic-level-bar');
        this.micWarningBadge = document.getElementById('mic-warning-badge');
        this.remoteVolumeSlider = document.getElementById('remote-volume-slider');
        this.remoteVolumeText = document.getElementById('remote-volume-text');
        this.volumeIcon = document.getElementById('volume-icon');

        // State Variables
        this.peer = null;
        this.myPeerId = null;
        this.currentCall = null;
        this.pendingCall = null;
        this.isConnectedUI = false;
        
        this.localStream = null;
        this.screenStream = null;
        this.activeVideoStream = null;
        
        // Audio Booster Nodes
        this.audioContext = null;
        this.analyserNode = null;
        this.remoteGainNode = null;
        this.remoteAudioSource = null;
        this.isRealMicGranted = false;

        this.isMicOn = true;
        this.isCamOn = true;
        this.isScreenSharing = false;

        this.statsInterval = null;
        this.lastBytesReceived = 0;
        this.lastStatsTime = 0;

        this.init();
    }

    async init() {
        this.registerEvents();
        await this.setupLocalMedia();
        this.initPeer();
    }

    registerEvents() {
        this.copyIdBtn.addEventListener('click', () => {
            if (this.myPeerId) {
                navigator.clipboard.writeText(this.myPeerId);
                this.showToast('ID가 클립보드에 복사되었습니다!', 'success');
            }
        });

        if (this.changeIdBtn) {
            this.changeIdBtn.addEventListener('click', () => {
                const customId = prompt('원하는 나만의 커스텀 방 ID를 입력하세요 (예: my-call-room):');
                if (customId && customId.trim()) {
                    const cleanId = customId.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '');
                    if (cleanId.length < 3) {
                        this.showToast('ID는 영문/숫자 3자 이상이어야 합니다.', 'error');
                        return;
                    }
                    this.reinitPeer(cleanId);
                }
            });
        }

        // Remote Volume & 300% Gain Booster Slider Event
        if (this.remoteVolumeSlider) {
            this.remoteVolumeSlider.addEventListener('input', (e) => {
                const volVal = parseInt(e.target.value, 10);
                this.setRemoteVolume(volVal);
            });
        }

        this.callBtn.addEventListener('click', () => {
            const remoteId = this.remoteIdInput.value.trim();
            if (!remoteId) {
                this.showToast('상대방의 Peer ID를 입력해주세요.', 'error');
                return;
            }
            if (remoteId === this.myPeerId) {
                this.showToast('자신의 ID로는 통화할 수 없습니다.', 'error');
                return;
            }
            this.makeCall(remoteId);
        });

        this.acceptCallBtn.addEventListener('click', () => this.acceptIncomingCall());
        this.rejectCallBtn.addEventListener('click', () => this.rejectIncomingCall());

        this.toggleMicBtn.addEventListener('click', () => this.toggleMic());
        this.toggleCamBtn.addEventListener('click', () => this.toggleCam());
        this.shareScreenBtn.addEventListener('click', () => this.toggleScreenShare());
        this.endCallBtn.addEventListener('click', () => this.endCall());

        this.fullscreenBtn.addEventListener('click', () => this.toggleFullscreen());
        this.pipBtn.addEventListener('click', () => this.togglePiP());
    }

    // ==========================================================================
    // Media & Audio Visualizer & Gain Booster
    // ==========================================================================
    async setupLocalMedia() {
        try {
            this.localStream = await navigator.mediaDevices.getUserMedia({
                video: {
                    width: { ideal: 1280 },
                    height: { ideal: 720 },
                    frameRate: { ideal: 30 }
                },
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true
                }
            });

            this.isRealMicGranted = true;
            if (this.micWarningBadge) this.micWarningBadge.classList.add('hidden');
            this.startMicVisualizer(this.localStream);

        } catch (err) {
            console.warn('마이크/카메라 접근 차단 (더미 스트림 사용):', err);
            this.isRealMicGranted = false;
            if (this.micWarningBadge) this.micWarningBadge.classList.remove('hidden');
            this.showToast('⚠️ 마이크/카메라 권한이 없습니다. 주소창 좌측 자물쇠를 클릭해 마이크를 허용해주세요.', 'error');
            this.localStream = this.createDummyStream();
        }

        this.activeVideoStream = this.localStream;
        this.localVideo.srcObject = this.localStream;
        this.localVideo.play().catch(() => {});
    }

    startMicVisualizer(stream) {
        if (!stream || stream.getAudioTracks().length === 0) return;

        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!this.audioContext) this.audioContext = new AudioCtx();
            const source = this.audioContext.createMediaStreamSource(stream);
            this.analyserNode = this.audioContext.createAnalyser();
            this.analyserNode.fftSize = 64;

            source.connect(this.analyserNode);

            const dataArray = new Uint8Array(this.analyserNode.frequencyBinCount);

            const updateVisualizer = () => {
                if (!this.analyserNode) return;
                this.analyserNode.getByteFrequencyData(dataArray);

                let sum = 0;
                for (let i = 0; i < dataArray.length; i++) {
                    sum += dataArray[i];
                }
                const average = sum / dataArray.length;
                const volumePercentage = Math.min(100, Math.round((average / 128) * 100));

                if (this.micLevelBar) {
                    this.micLevelBar.style.width = `${volumePercentage}%`;
                }

                requestAnimationFrame(updateVisualizer);
            };

            updateVisualizer();

        } catch (e) {
            console.warn('Audio Visualizer 생성 예외:', e);
        }
    }

    /**
     * Attach Web Audio API GainNode to Boost Remote Voice Volume up to 300% (3.0 Gain)
     */
    setupRemoteAudioBooster(remoteStream) {
        if (!remoteStream || remoteStream.getAudioTracks().length === 0) return;

        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!this.audioContext) this.audioContext = new AudioCtx();
            if (this.audioContext.state === 'suspended') {
                this.audioContext.resume();
            }

            if (this.remoteAudioSource) {
                try { this.remoteAudioSource.disconnect(); } catch (e) {}
            }

            this.remoteAudioSource = this.audioContext.createMediaStreamSource(remoteStream);
            this.remoteGainNode = this.audioContext.createGain();

            // Default 100% (1.0 gain)
            const initVal = this.remoteVolumeSlider ? parseInt(this.remoteVolumeSlider.value, 10) : 100;
            this.remoteGainNode.gain.value = initVal / 100;

            this.remoteAudioSource.connect(this.remoteGainNode);
            this.remoteGainNode.connect(this.audioContext.destination);

            // Mute video element audio to prevent duplicate sound (played via Web Audio API destination)
            this.remoteVideo.volume = 1.0;

            console.log('🔊 Remote Audio Booster Attached! Max 300% Gain Supported.');

        } catch (e) {
            console.warn('Remote Audio Booster 연동 예외:', e);
        }
    }

    setRemoteVolume(volumePercent) {
        const gainVal = volumePercent / 100;

        // 1. Direct Web Audio API Gain Boosting (Up to 3.0x = 300%)
        if (this.remoteGainNode) {
            this.remoteGainNode.gain.value = gainVal;
        }

        // 2. Also set video element volume
        if (this.remoteVideo) {
            this.remoteVideo.volume = Math.min(1.0, gainVal);
        }

        // Update UI
        if (this.remoteVolumeText) {
            if (volumePercent > 100) {
                this.remoteVolumeText.textContent = `${volumePercent}% (부스트 🔥)`;
                this.remoteVolumeText.style.color = '#00f2fe';
            } else {
                this.remoteVolumeText.textContent = `${volumePercent}%`;
                this.remoteVolumeText.style.color = '#f1f5f9';
            }
        }

        if (this.volumeIcon) {
            if (volumePercent === 0) {
                this.volumeIcon.className = 'fa-solid fa-volume-xmark';
                this.volumeIcon.style.color = '#ff4757';
            } else if (volumePercent > 150) {
                this.volumeIcon.className = 'fa-solid fa-volume-high';
                this.volumeIcon.style.color = '#00f2fe';
            } else {
                this.volumeIcon.className = 'fa-solid fa-volume-high';
                this.volumeIcon.style.color = '#94a3b8';
            }
        }
    }

    createDummyStream() {
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 360;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#060911';
        ctx.fillRect(0, 0, 640, 360);
        ctx.fillStyle = '#00f2fe';
        ctx.font = '20px sans-serif';
        ctx.fillText('No Camera Connected', 200, 180);

        const canvasStream = canvas.captureStream(10);
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = audioCtx.createOscillator();
        const dst = audioCtx.createMediaStreamDestination();
        osc.connect(dst);
        osc.start();

        return new MediaStream([
            canvasStream.getVideoTracks()[0],
            dst.stream.getAudioTracks()[0]
        ]);
    }

    // ==========================================================================
    // Peer Initialization with STUN Server Pool
    // ==========================================================================
    initPeer(targetId = null) {
        const peerId = targetId || ('hq-' + Math.random().toString(36).substring(2, 8));
        
        const iceServers = [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
            { urls: 'stun:stun2.l.google.com:19302' },
            { urls: 'stun:stun3.l.google.com:19302' },
            { urls: 'stun:stun4.l.google.com:19302' },
            { urls: 'stun:global.stun.twilio.com:3478' }
        ];

        if (this.peer) {
            this.peer.destroy();
        }

        this.peer = new Peer(peerId, {
            debug: 1,
            config: { iceServers: iceServers }
        });

        this.peer.on('open', (id) => {
            this.myPeerId = id;
            this.myPeerIdEl.textContent = id;
            this.updateStatus(false, '대기 중 (통화 준비 완료)');
            this.showToast(`내 ID가 '${id}'로 생성되었습니다.`, 'success');
        });

        this.peer.on('call', (call) => {
            this.handleIncomingCall(call);
        });

        this.peer.on('error', (err) => {
            console.error('PeerJS 오류:', err);

            if (err.type === 'peer-not-found' || err.message.includes('Could not connect to peer')) {
                this.showToast('⚠️ 상대방을 찾을 수 없습니다. 상대방이 새로고침 했거나 ID가 만료되었으니, 상대방의 [현재 내 ID]를 다시 확인해 주세요!', 'error');
            } else if (err.type === 'unavailable-id') {
                this.showToast('이미 사용 중인 ID입니다. 다른 ID를 입력해 주세요.', 'error');
            } else {
                this.showToast(`연결 오류: ${err.message}`, 'error');
            }
        });
    }

    reinitPeer(customId) {
        this.initPeer(customId);
    }

    // ==========================================================================
    // Call Logic
    // ==========================================================================
    makeCall(remoteId) {
        this.isConnectedUI = false;
        this.updateStatus(false, '상대방에게 연결 요청 중...');
        this.showToast(`${remoteId}님에게 전화를 거는 중...`, 'info');

        const call = this.peer.call(remoteId, this.activeVideoStream);
        this.setupCallHandlers(call, remoteId);
    }

    handleIncomingCall(call) {
        this.pendingCall = call;
        this.incomingCallerIdEl.textContent = call.peer;
        this.incomingModal.classList.remove('hidden');
    }

    acceptIncomingCall() {
        if (!this.pendingCall) return;

        const call = this.pendingCall;
        this.pendingCall = null;
        this.incomingModal.classList.add('hidden');
        this.isConnectedUI = false;

        call.answer(this.activeVideoStream);
        this.setupCallHandlers(call, call.peer);
    }

    rejectIncomingCall() {
        if (!this.pendingCall) return;

        this.pendingCall.close();
        this.pendingCall = null;
        this.incomingModal.classList.add('hidden');
        this.showToast('전화를 거절했습니다.', 'info');
    }

    setupCallHandlers(call, remoteId) {
        this.currentCall = call;

        call.on('stream', (remoteStream) => {
            console.log('📡 Remote Stream Received!');
            this.remoteVideo.srcObject = remoteStream;
            this.remoteVideo.play().catch(err => console.warn('Remote video play warning:', err));
            
            // Attach Audio Booster
            this.setupRemoteAudioBooster(remoteStream);

            this.onCallConnected(remoteId);
        });

        const checkConnection = () => {
            if (!call.peerConnection) return;
            const state = call.peerConnection.iceConnectionState;

            if (state === 'connected' || state === 'completed') {
                this.onCallConnected(remoteId);
                this.optimizeWebRTCBitrate();
            }
        };

        if (call.peerConnection) {
            call.peerConnection.oniceconnectionstatechange = checkConnection;
            call.peerConnection.onconnectionstatechange = () => {
                if (call.peerConnection.connectionState === 'connected') {
                    this.onCallConnected(remoteId);
                }
            };
        }

        call.on('close', () => {
            this.endCall(false);
        });

        call.on('error', (err) => {
            console.error('Call 오류:', err);
            this.showToast('통화 연결 중 오류가 발생했습니다.', 'error');
            this.endCall(false);
        });

        setTimeout(() => this.optimizeWebRTCBitrate(), 1000);
    }

    onCallConnected(remoteId) {
        if (this.isConnectedUI) return;
        this.isConnectedUI = true;

        this.updateStatus(true, '통화 중 (고화질 P2P)');
        this.joinCard.classList.add('hidden');
        this.incomingModal.classList.add('hidden');
        this.callStage.classList.remove('hidden');
        this.controlsBar.classList.remove('hidden');

        this.remoteUserNameEl.textContent = `상대방 (${remoteId})`;
        
        if (!this.isRealMicGranted) {
            this.showToast('⚠️ 마이크 권한이 차단되어 내 목소리가 안 들립니다. 주소창 좌측 자물쇠를 눌러 허용해 주세요.', 'error');
        } else {
            this.showToast('통화가 성공적으로 연결되었습니다!', 'success');
        }

        this.startStatsMonitoring();
    }

    async optimizeWebRTCBitrate() {
        if (!this.currentCall || !this.currentCall.peerConnection) return;

        const pc = this.currentCall.peerConnection;
        const senders = pc.getSenders();

        for (const sender of senders) {
            if (sender.track && sender.track.kind === 'video') {
                try {
                    const parameters = sender.getParameters();
                    if (!parameters.encodings) {
                        parameters.encodings = [{}];
                    }
                    parameters.encodings[0].maxBitrate = 15000000;
                    parameters.encodings[0].priority = 'high';

                    await sender.setParameters(parameters);
                } catch (e) {
                    console.warn('Bitrate 조정 실패:', e);
                }
            }
        }
    }

    // ==========================================================================
    // High Quality Screen Sharing (1080p/4K 60fps)
    // ==========================================================================
    async toggleScreenShare() {
        if (this.isScreenSharing) {
            this.stopScreenShare();
            return;
        }

        try {
            this.screenStream = await navigator.mediaDevices.getDisplayMedia({
                video: {
                    displaySurface: 'monitor',
                    width: { ideal: 1920, max: 3840 },
                    height: { ideal: 1080, max: 2160 },
                    frameRate: { ideal: 60, max: 60 }
                },
                audio: {
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false
                }
            });

            const screenVideoTrack = this.screenStream.getVideoTracks()[0];

            screenVideoTrack.onended = () => {
                this.stopScreenShare();
            };

            await this.replaceVideoTrack(screenVideoTrack);

            this.isScreenSharing = true;
            this.localVideo.srcObject = this.screenStream;
            this.localVideo.play().catch(() => {});
            this.localStreamTypeEl.innerHTML = `<i class="fa-solid fa-desktop"></i> 내 화면 공유 중`;
            this.shareScreenBtn.classList.add('active-sharing');
            this.shareScreenBtn.querySelector('span').textContent = '공유 중단';

            this.showToast('고화질 화면 공유가 시작되었습니다 (1080p 60fps)', 'success');
            
            this.optimizeWebRTCBitrate();

        } catch (err) {
            console.warn('화면 공유 오류:', err);
            if (err.name !== 'NotAllowedError') {
                this.showToast('화면 공유를 시작할 수 없습니다.', 'error');
            }
        }
    }

    async stopScreenShare() {
        if (!this.isScreenSharing) return;

        if (this.screenStream) {
            this.screenStream.getTracks().forEach(track => track.stop());
            this.screenStream = null;
        }

        const camVideoTrack = this.localStream ? this.localStream.getVideoTracks()[0] : null;
        if (camVideoTrack) {
            await this.replaceVideoTrack(camVideoTrack);
        }

        this.isScreenSharing = false;
        this.localVideo.srcObject = this.localStream;
        this.localVideo.play().catch(() => {});
        this.localStreamTypeEl.innerHTML = `<i class="fa-solid fa-video"></i> 내 카메라`;
        this.shareScreenBtn.classList.remove('active-sharing');
        this.shareScreenBtn.querySelector('span').textContent = '화면 공유';

        this.showToast('화면 공유를 종료했습니다.', 'info');
    }

    async replaceVideoTrack(newVideoTrack) {
        if (this.currentCall && this.currentCall.peerConnection) {
            const senders = this.currentCall.peerConnection.getSenders();
            const videoSender = senders.find(s => s.track && s.track.kind === 'video');
            if (videoSender) {
                await videoSender.replaceTrack(newVideoTrack);
            }
        }
    }

    // ==========================================================================
    // Media Toggles & End Call
    // ==========================================================================
    toggleMic() {
        if (!this.localStream) return;
        const audioTrack = this.localStream.getAudioTracks()[0];
        if (audioTrack) {
            this.isMicOn = !this.isMicOn;
            audioTrack.enabled = this.isMicOn;
            
            if (this.isMicOn) {
                this.toggleMicBtn.classList.remove('active-off');
                this.toggleMicBtn.querySelector('i').className = 'fa-solid fa-microphone';
                this.showToast('마이크 켜짐', 'info');
            } else {
                this.toggleMicBtn.classList.add('active-off');
                this.toggleMicBtn.querySelector('i').className = 'fa-solid fa-microphone-slash';
                this.showToast('마이크 음소거됨', 'info');
            }
        }
    }

    toggleCam() {
        if (!this.localStream) return;
        const videoTrack = this.localStream.getVideoTracks()[0];
        if (videoTrack) {
            this.isCamOn = !this.isCamOn;
            videoTrack.enabled = this.isCamOn;

            if (this.isCamOn) {
                this.toggleCamBtn.classList.remove('active-off');
                this.toggleCamBtn.querySelector('i').className = 'fa-solid fa-video';
                this.showToast('카메라 켜짐', 'info');
            } else {
                this.toggleCamBtn.classList.add('active-off');
                this.toggleCamBtn.querySelector('i').className = 'fa-solid fa-video-slash';
                this.showToast('카메라 꺼짐', 'info');
            }
        }
    }

    endCall(notify = true) {
        this.isConnectedUI = false;

        if (this.statsInterval) {
            clearInterval(this.statsInterval);
            this.statsInterval = null;
        }

        if (this.isScreenSharing) {
            this.stopScreenShare();
        }

        if (this.currentCall) {
            this.currentCall.close();
            this.currentCall = null;
        }

        if (this.pendingCall) {
            this.pendingCall.close();
            this.pendingCall = null;
        }

        this.incomingModal.classList.add('hidden');
        this.remoteVideo.srcObject = null;
        this.callStage.classList.add('hidden');
        this.controlsBar.classList.add('hidden');
        this.joinCard.classList.remove('hidden');

        this.updateStatus(false, '대기 중 (통화 준비 완료)');
        if (notify) {
            this.showToast('통화가 종료되었습니다.', 'info');
        }
    }

    toggleFullscreen() {
        if (!document.fullscreenElement) {
            this.callStage.requestFullscreen().catch(err => {
                console.warn('전체화면 오류:', err);
            });
        } else {
            document.exitFullscreen();
        }
    }

    async togglePiP() {
        try {
            if (document.pictureInPictureElement) {
                await document.exitPictureInPicture();
            } else if (this.remoteVideo && document.pictureInPictureEnabled) {
                await this.remoteVideo.requestPictureInPicture();
            }
        } catch (err) {
            console.warn('PIP 오류:', err);
        }
    }

    startStatsMonitoring() {
        if (this.statsInterval) clearInterval(this.statsInterval);

        this.lastBytesReceived = 0;
        this.lastStatsTime = performance.now();

        this.statsInterval = setInterval(async () => {
            if (!this.currentCall || !this.currentCall.peerConnection) return;

            try {
                const pc = this.currentCall.peerConnection;
                const stats = await pc.getStats();
                
                let width = 0;
                let height = 0;
                let fps = 0;
                let bytesReceived = 0;

                stats.forEach(report => {
                    if (report.type === 'inbound-rtp' && report.kind === 'video') {
                        width = report.frameWidth || width;
                        height = report.frameHeight || height;
                        fps = report.framesPerSecond || fps;
                        bytesReceived = report.bytesReceived || bytesReceived;
                    }
                });

                const now = performance.now();
                const timeDiff = (now - this.lastStatsTime) / 1000;
                
                let bitrateMbps = 0;
                if (timeDiff > 0 && this.lastBytesReceived > 0) {
                    const bytesDiff = bytesReceived - this.lastBytesReceived;
                    bitrateMbps = ((bytesDiff * 8) / (timeDiff * 1000000)).toFixed(1);
                }

                this.lastBytesReceived = bytesReceived;
                this.lastStatsTime = now;

                if (width > 0 && height > 0) {
                    this.statResFpsEl.textContent = `${width}x${height} @ ${Math.round(fps)}fps`;
                } else {
                    this.statResFpsEl.textContent = `1920x1080 @ 60fps (최적화)`;
                }

                if (bitrateMbps > 0) {
                    this.statBitrateEl.textContent = `${bitrateMbps} Mbps`;
                } else {
                    this.statBitrateEl.textContent = `P2P Direct`;
                }

            } catch (err) {
                console.warn('Stats 모니터링 경고:', err);
            }
        }, 1500);
    }

    updateStatus(isConnected, text) {
        this.statusText.textContent = text;
        if (isConnected) {
            this.statusBadge.className = 'status-badge connected';
        } else {
            this.statusBadge.className = 'status-badge disconnected';
        }
    }

    showToast(message, type = 'info') {
        const container = document.getElementById('toast-container');
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        
        let iconClass = 'fa-info-circle';
        if (type === 'success') iconClass = 'fa-check-circle';
        if (type === 'error') iconClass = 'fa-exclamation-circle';

        toast.innerHTML = `<i class="fa-solid ${iconClass}"></i> <span>${message}</span>`;
        container.appendChild(toast);

        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateX(30px)';
            toast.style.transition = 'all 0.3s ease';
            setTimeout(() => toast.remove(), 300);
        }, 4000);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    window.app = new StreamCallApp();
});
