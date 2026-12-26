import { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Hand,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  PenTool,
  PhoneOff,
  Radio,
  ShieldCheck,
  Unlock,
  Users,
  Video,
  VideoOff,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { api, getAuthToken } from '../api.ts';
import { getCopy } from '../i18n.ts';
import type {
  ChatMessage,
  ClassRecord,
  Language,
  LiveRoomState,
  User,
  WhiteboardStroke,
} from '../types.ts';
import { WhiteboardCanvas } from './WhiteboardCanvas.tsx';

interface LiveClassroomProps {
  cls: ClassRecord;
  user: User;
  lang: Language;
  onExit: () => void;
}

type SideTab = 'people' | 'chat' | 'polls' | 'board';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export function LiveClassroom({ cls, user, lang, onExit }: LiveClassroomProps) {
  const t = getCopy(lang);
  const isHost = user.role === 'teacher' && cls.teacherId === user.id;

  const [status, setStatus] = useState<'connecting' | 'waiting' | 'admitted' | 'removed' | 'ended' | 'error'>(
    'connecting'
  );
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [room, setRoom] = useState<LiveRoomState | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Local media controls
  const [muted, setMuted] = useState(!isHost);
  const [videoOn, setVideoOn] = useState(true);
  const [lowDataMode, setLowDataMode] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);

  // Side drawer / view
  const [sideTab, setSideTab] = useState<SideTab>('people');
  const [showBoardMain, setShowBoardMain] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  // Chat & poll drafts
  const [chatDraft, setChatDraft] = useState('');
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOpt1, setPollOpt1] = useState('');
  const [pollOpt2, setPollOpt2] = useState('');
  const [pollOpt3, setPollOpt3] = useState('');

  // Remote WebRTC streams keyed by userId
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});

  const wsRef = useRef<WebSocket | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3200);
  }

  function sendWs(payload: Record<string, unknown>) {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  // Acquire camera/mic gracefully
  useEffect(() => {
    let cancelled = false;
    async function initMedia() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaNotice(
          lang === 'hi'
            ? 'इस ब्राउज़र में कैमरा/माइक उपलब्ध नहीं है — ऑडियो-फ्री मोड सक्रिय है।'
            : 'Camera/mic unavailable in this browser — continuing in avatar mode.'
        );
        setVideoOn(false);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: lowDataMode
            ? { width: 320, height: 180, frameRate: 10 }
            : { width: 640, height: 360, frameRate: 24 },
        });
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        stream.getAudioTracks().forEach((tr) => {
          tr.enabled = !muted;
        });
        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
      } catch {
        setMediaNotice(
          lang === 'hi'
            ? 'कैमरा या माइक की अनुमति नहीं मिली। आप फिर भी क्लास, चैट, पोल और व्हाइटबोर्ड इस्तेमाल कर सकते हैं।'
            : 'Camera or mic permission denied. You can still use chat, polls, waiting room, and whiteboard.'
        );
        setVideoOn(false);
      }
    }
    initMedia();
    return () => {
      cancelled = true;
      localStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      screenStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-apply video track constraints when low-data mode toggles
  useEffect(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const vTrack = stream.getVideoTracks()[0];
    if (vTrack && vTrack.applyConstraints) {
      vTrack
        .applyConstraints(
          lowDataMode
            ? { width: 320, height: 180, frameRate: 10 }
            : { width: 640, height: 360, frameRate: 24 }
        )
        .catch(() => {});
    }
  }, [lowDataMode]);

  // Attach local stream to video element when mounted
  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = screenStreamRef.current || localStreamRef.current;
    }
  }, [status, videoOn, screenSharing, showBoardMain]);

  // WebRTC Peer helpers
  function createPeerConnection(targetId: string): RTCPeerConnection {
    const existing = peersRef.current.get(targetId);
    if (existing) return existing;
    const pc = new RTCPeerConnection(RTC_CONFIG);

    const activeStream = screenStreamRef.current || localStreamRef.current;
    if (activeStream) {
      activeStream.getTracks().forEach((track) => {
        pc.addTrack(track, activeStream);
      });
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        sendWs({ type: 'rtc:ice', targetId, data: ev.candidate });
      }
    };

    pc.ontrack = (ev) => {
      const [remoteStream] = ev.streams;
      if (remoteStream) {
        setRemoteStreams((prev) => ({ ...prev, [targetId]: remoteStream }));
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'closed' || pc.connectionState === 'failed') {
        peersRef.current.delete(targetId);
        setRemoteStreams((prev) => {
          const next = { ...prev };
          delete next[targetId];
          return next;
        });
      }
    };

    peersRef.current.set(targetId, pc);
    return pc;
  }

  // WebSocket lifecycle
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      sendWs({ type: 'auth', token: getAuthToken() });
    };

    ws.onmessage = async (event) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(event.data as string) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'auth:ok') {
        sendWs({ type: 'room:join', classId: cls.id, lowDataMode });
        return;
      }

      if (type === 'auth:error' || type === 'room:error') {
        setStatus('error');
        setStatusMessage(String(msg.error || 'Could not enter classroom.'));
        return;
      }

      if (type === 'room:waiting') {
        setStatus('waiting');
        return;
      }

      if (type === 'room:admitted') {
        const nextRoom = msg.room as LiveRoomState;
        setRoom(nextRoom);
        setStatus('admitted');
        // Initiate WebRTC offers toward all peers already in the room
        for (const p of nextRoom.participants) {
          if (p.userId !== user.id) {
            const pc = createPeerConnection(p.userId);
            const offer = await pc.createOffer().catch(() => null);
            if (offer) {
              await pc.setLocalDescription(offer);
              sendWs({ type: 'rtc:offer', targetId: p.userId, data: offer });
            }
          }
        }
        return;
      }

      if (type === 'room:state') {
        const nextRoom = msg.room as LiveRoomState;
        setRoom(nextRoom);
        // Clean up disconnected peers
        const activeIds = new Set(nextRoom.participants.map((p) => p.userId));
        for (const [peerId, pc] of peersRef.current.entries()) {
          if (!activeIds.has(peerId)) {
            pc.close();
            peersRef.current.delete(peerId);
            setRemoteStreams((prev) => {
              const next = { ...prev };
              delete next[peerId];
              return next;
            });
          }
        }
        return;
      }

      if (type === 'chat:new') {
        const chatMsg = msg.message as ChatMessage;
        setRoom((prev) => {
          if (!prev) return prev;
          if (prev.chat.some((c) => c.id === chatMsg.id)) return prev;
          return { ...prev, chat: [...prev.chat, chatMsg] };
        });
        return;
      }

      if (type === 'wb:stroke') {
        const stroke = msg.stroke as WhiteboardStroke;
        setRoom((prev) => {
          if (!prev) return prev;
          if (prev.strokes.some((s) => s.id === stroke.id)) return prev;
          return { ...prev, strokes: [...prev.strokes, stroke] };
        });
        return;
      }

      if (type === 'wb:clear') {
        setRoom((prev) => (prev ? { ...prev, strokes: [] } : prev));
        return;
      }

      if (type === 'control:muted_by_host') {
        setMuted(true);
        localStreamRef.current?.getAudioTracks().forEach((tr) => {
          tr.enabled = false;
        });
        showToast(t.live.hostMutedToast);
        return;
      }

      if (type === 'room:removed') {
        setStatus('removed');
        setStatusMessage(String(msg.reason || 'Removed from class.'));
        return;
      }

      if (type === 'room:ended') {
        setStatus('ended');
        return;
      }

      if (type === 'rtc:offer') {
        const fromId = String(msg.fromId || '');
        const pc = createPeerConnection(fromId);
        await pc.setRemoteDescription(new RTCSessionDescription(msg.data as RTCSessionDescriptionInit));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendWs({ type: 'rtc:answer', targetId: fromId, data: answer });
        return;
      }

      if (type === 'rtc:answer') {
        const fromId = String(msg.fromId || '');
        const pc = peersRef.current.get(fromId);
        if (pc) {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.data as RTCSessionDescriptionInit));
        }
        return;
      }

      if (type === 'rtc:ice') {
        const fromId = String(msg.fromId || '');
        const pc = peersRef.current.get(fromId);
        if (pc && msg.data) {
          await pc.addIceCandidate(new RTCIceCandidate(msg.data as RTCIceCandidateInit)).catch(() => {});
        }
      }
    };

    return () => {
      sendWs({ type: 'room:leave' });
      peersRef.current.forEach((pc) => pc.close());
      peersRef.current.clear();
      ws.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cls.id]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [room?.chat.length]);

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((tr) => {
      tr.enabled = !next;
    });
    sendWs({ type: 'participant:update', muted: next });
  }

  function toggleVideo() {
    const next = !videoOn;
    setVideoOn(next);
    localStreamRef.current?.getVideoTracks().forEach((tr) => {
      tr.enabled = next;
    });
    sendWs({ type: 'participant:update', videoOn: next });
  }

  function toggleLowData() {
    const next = !lowDataMode;
    setLowDataMode(next);
    sendWs({ type: 'participant:update', lowDataMode: next });
  }

  function toggleRaiseHand() {
    const next = !handRaised;
    setHandRaised(next);
    sendWs({ type: 'participant:update', handRaised: next });
  }

  async function toggleScreenShare() {
    if (!isHost) return;
    if (screenSharing) {
      screenStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      screenStreamRef.current = null;
      setScreenSharing(false);
      const camTrack = localStreamRef.current?.getVideoTracks()[0];
      if (camTrack) {
        peersRef.current.forEach((pc) => {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
          sender?.replaceTrack(camTrack).catch(() => {});
        });
      }
      sendWs({ type: 'participant:update', screenSharing: false });
      return;
    }
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = display;
      const screenTrack = display.getVideoTracks()[0];
      peersRef.current.forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        sender?.replaceTrack(screenTrack).catch(() => {});
      });
      screenTrack.onended = () => {
        setScreenSharing(false);
        screenStreamRef.current = null;
        sendWs({ type: 'participant:update', screenSharing: false });
      };
      setScreenSharing(true);
      sendWs({ type: 'participant:update', screenSharing: true });
    } catch {
      showToast(lang === 'hi' ? 'स्क्रीन साझा रद्द किया गया।' : 'Screen share cancelled.');
    }
  }

  function handleSendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!chatDraft.trim()) return;
    sendWs({ type: 'chat:send', text: chatDraft.trim() });
    setChatDraft('');
  }

  function handleCreatePoll(e: React.FormEvent) {
    e.preventDefault();
    const opts = [pollOpt1, pollOpt2, pollOpt3].map((s) => s.trim()).filter(Boolean);
    if (!pollQuestion.trim() || opts.length < 2) return;
    sendWs({ type: 'poll:create', question: pollQuestion.trim(), options: opts });
    setPollQuestion('');
    setPollOpt1('');
    setPollOpt2('');
    setPollOpt3('');
  }

  async function handleLeaveOrEnd() {
    if (isHost) {
      await api.endLiveClass(cls.id).catch(() => {});
    } else {
      sendWs({ type: 'room:leave' });
    }
    onExit();
  }

  // Waiting Room / Terminal States
  if (status !== 'admitted' || !room) {
    return (
      <div className="min-h-screen bg-[#0b1218] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#131e28] border border-white/10 rounded-2xl p-8 text-center space-y-5">
          {status === 'waiting' && (
            <>
              <div className="w-12 h-12 rounded-full bg-[#0f766e]/20 text-teal-300 mx-auto flex items-center justify-center">
                <Users className="w-6 h-6" />
              </div>
              <h1 className="text-xl font-bold">{t.live.waitingRoomTitle}</h1>
              <p className="text-sm text-slate-300">{t.live.waitingRoomDesc}</p>
              <div className="text-xs text-slate-400">
                {cls.title} · {cls.teacherName}
              </div>
              <button
                type="button"
                onClick={onExit}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-medium"
              >
                {t.live.leaveWaiting}
              </button>
            </>
          )}
          {status === 'connecting' && (
            <>
              <p className="text-base font-medium text-slate-200">
                {lang === 'hi' ? 'कक्षा से जुड़ रहे हैं...' : 'Connecting to classroom...'}
              </p>
              <button
                type="button"
                onClick={onExit}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-white/10 text-sm"
              >
                {t.live.backToDashboard}
              </button>
            </>
          )}
          {(status === 'removed' || status === 'ended' || status === 'error') && (
            <>
              <h1 className="text-xl font-bold">
                {status === 'ended'
                  ? t.live.endedTitle
                  : status === 'removed'
                  ? t.live.removedTitle
                  : lang === 'hi'
                  ? 'प्रवेश नहीं हो सका'
                  : 'Could not join class'}
              </h1>
              {statusMessage && <p className="text-sm text-slate-300">{statusMessage}</p>}
              <button
                type="button"
                onClick={onExit}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white text-sm font-semibold"
              >
                {t.live.backToDashboard}
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  const totalParticipants = room.participants.length;
  const consentedCount = room.participants.filter((p) => room.recording.consents[p.userId]).length;
  const myConsent = room.recording.consents[user.id];
  const raisedHands = room.participants
    .filter((p) => p.handRaised)
    .sort((a, b) => (a.handRaisedAt || '').localeCompare(b.handRaisedAt || ''));
  const canDraw = isHost || room.allowStudentDraw;

  const sideContent = (
    <div className="flex flex-col h-full bg-white text-slate-900">
      <div className="grid grid-cols-4 border-b border-slate-200 shrink-0">
        {(['people', 'chat', 'polls', 'board'] as SideTab[]).map((tabKey) => (
          <button
            key={tabKey}
            type="button"
            onClick={() => {
              setSideTab(tabKey);
              if (tabKey === 'board') setShowBoardMain(true);
            }}
            className={`min-h-[46px] text-xs font-semibold flex items-center justify-center gap-1 border-b-2 transition-colors whitespace-nowrap ${
              sideTab === tabKey
                ? 'border-[#0f766e] text-[#0f766e]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tabKey === 'people' && <Users className="w-3.5 h-3.5" />}
            {tabKey === 'chat' && <MessageSquare className="w-3.5 h-3.5" />}
            {tabKey === 'polls' && <BarChart3 className="w-3.5 h-3.5" />}
            {tabKey === 'board' && <PenTool className="w-3.5 h-3.5" />}
            <span>{t.live.tabs[tabKey]}</span>
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {sideTab === 'people' && (
          <div className="space-y-5">
            {isHost && room.waiting.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-amber-800">
                    {t.live.waitingQueue} ({room.waiting.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => sendWs({ type: 'waiting:admit_all' })}
                    className="text-xs font-semibold text-[#0f766e] hover:underline"
                  >
                    {t.live.admitAll}
                  </button>
                </div>
                <div className="divide-y divide-amber-100 bg-amber-50 border border-amber-200 rounded-xl">
                  {room.waiting.map((w) => (
                    <div key={w.userId} className="p-3 flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-900 truncate">{w.name}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => sendWs({ type: 'waiting:admit', userId: w.userId })}
                          className="min-h-[34px] px-2.5 rounded-lg bg-[#0f766e] text-white text-xs font-semibold"
                        >
                          {t.live.admit}
                        </button>
                        <button
                          type="button"
                          onClick={() => sendWs({ type: 'waiting:reject', userId: w.userId })}
                          className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-medium"
                        >
                          {t.live.remove}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {raisedHands.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-600">
                  {t.live.raiseHand} ({raisedHands.length})
                </h3>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {raisedHands.map((p) => (
                    <div key={p.userId} className="px-3 py-2 flex items-center justify-between text-sm">
                      <span className="font-medium text-slate-900">{p.name}</span>
                      <Hand className="w-4 h-4 text-amber-600" />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-600">
                  {t.live.participants} ({totalParticipants})
                </h3>
                {isHost && (
                  <button
                    type="button"
                    onClick={() => sendWs({ type: 'control:mute_all' })}
                    className="text-xs font-semibold text-rose-700 hover:underline flex items-center gap-1"
                  >
                    <VolumeX className="w-3.5 h-3.5" />
                    <span>{t.live.muteAll}</span>
                  </button>
                )}
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {room.participants.map((p) => (
                  <div key={p.userId} className="p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">
                        {p.name} {p.userId === user.id ? '(You)' : ''}
                      </div>
                      <div className="text-xs text-slate-500 capitalize">
                        {t.roles[p.role]} · {p.muted ? 'Muted' : 'Mic On'}
                        {p.lowDataMode ? ' · Low-Data' : ''}
                      </div>
                    </div>
                    {isHost && p.role !== 'teacher' && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => sendWs({ type: 'control:mute_user', userId: p.userId })}
                          className="min-h-[34px] px-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs"
                          aria-label="Mute participant"
                        >
                          <MicOff className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => sendWs({ type: 'control:remove_user', userId: p.userId })}
                          className="min-h-[34px] px-2 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-medium"
                        >
                          {t.live.remove}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {sideTab === 'chat' && (
          <div className="flex flex-col h-full gap-3">
            <div className="flex items-start gap-2 rounded-xl bg-[#f0fdfa] border border-[#ccfbf1] px-3 py-2 text-xs text-[#115e59]">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{t.live.publicChatNotice}</span>
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto min-h-[180px]">
              {room.chat.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl px-3 py-2 text-sm ${
                    m.senderId === user.id ? 'bg-[#0f766e] text-white ml-6' : 'bg-slate-100 text-slate-900 mr-6'
                  }`}
                >
                  <div
                    className={`text-[11px] font-medium mb-0.5 ${
                      m.senderId === user.id ? 'text-teal-100' : 'text-slate-500'
                    }`}
                  >
                    {m.senderName} · {t.roles[m.senderRole]}
                  </div>
                  <p className="break-words">{m.text}</p>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>
            <form onSubmit={handleSendChat} className="flex gap-2 pt-2 border-t border-slate-100">
              <input
                value={chatDraft}
                onChange={(e) => setChatDraft(e.target.value)}
                placeholder={t.live.chatPlaceholder}
                className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0f766e]"
              />
              <button
                type="submit"
                className="min-h-[42px] px-4 rounded-xl bg-[#0f766e] text-white text-sm font-semibold shrink-0"
              >
                {t.live.send}
              </button>
            </form>
          </div>
        )}

        {sideTab === 'polls' && (
          <div className="space-y-5">
            {isHost && (
              <form
                onSubmit={handleCreatePoll}
                className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5"
              >
                <div className="text-xs font-semibold text-slate-800">{t.live.createPoll}</div>
                <input
                  required
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  placeholder={t.live.pollQuestion}
                  className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs"
                />
                <input
                  required
                  value={pollOpt1}
                  onChange={(e) => setPollOpt1(e.target.value)}
                  placeholder={`${t.live.pollOption} 1`}
                  className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs"
                />
                <input
                  required
                  value={pollOpt2}
                  onChange={(e) => setPollOpt2(e.target.value)}
                  placeholder={`${t.live.pollOption} 2`}
                  className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs"
                />
                <input
                  value={pollOpt3}
                  onChange={(e) => setPollOpt3(e.target.value)}
                  placeholder={`${t.live.pollOption} 3 (optional)`}
                  className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs"
                />
                <button
                  type="submit"
                  className="w-full min-h-[38px] rounded-lg bg-[#0f766e] text-white text-xs font-semibold"
                >
                  {t.live.launchPoll}
                </button>
              </form>
            )}

            {room.polls.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-6">{t.live.noPolls}</p>
            ) : (
              room.polls.map((poll) => {
                const totalVotes = poll.options.reduce((sum, o) => sum + o.votes, 0);
                const myVote = poll.voters[user.id];
                return (
                  <div
                    key={poll.id}
                    className="border border-slate-200 rounded-xl p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">{poll.question}</p>
                      <span className="text-[11px] text-slate-500 shrink-0 tabular-nums">
                        {totalVotes} votes
                      </span>
                    </div>
                    <div className="space-y-2">
                      {poll.options.map((opt) => {
                        const pct = totalVotes > 0 ? Math.round((opt.votes / totalVotes) * 100) : 0;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={!poll.active || Boolean(myVote)}
                            onClick={() =>
                              sendWs({ type: 'poll:vote', pollId: poll.id, optionId: opt.id })
                            }
                            className={`w-full text-left rounded-lg border px-3 py-2 text-xs relative overflow-hidden ${
                              myVote === opt.id
                                ? 'border-[#0f766e] bg-[#f0fdfa]'
                                : 'border-slate-200 bg-white hover:bg-slate-50'
                            }`}
                          >
                            <div
                              className="absolute inset-y-0 left-0 bg-[#0f766e]/10 transition-all"
                              style={{ width: `${pct}%` }}
                            />
                            <div className="relative flex justify-between gap-2 font-medium">
                              <span>{opt.label}</span>
                              <span className="tabular-nums">{pct}%</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                    {isHost && poll.active && (
                      <button
                        type="button"
                        onClick={() => sendWs({ type: 'poll:close', pollId: poll.id })}
                        className="text-xs font-medium text-rose-700 hover:underline"
                      >
                        {t.live.closePoll}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {sideTab === 'board' && (
          <div className="text-xs text-slate-600 space-y-2">
            <p>
              {lang === 'hi'
                ? 'व्हाइटबोर्ड मुख्य स्क्रीन पर खुला है।'
                : 'The collaborative whiteboard is open on the main stage.'}
            </p>
            <button
              type="button"
              onClick={() => setShowBoardMain((v) => !v)}
              className="min-h-[40px] w-full rounded-xl border border-slate-200 font-semibold text-slate-800 hover:bg-slate-50"
            >
              {showBoardMain
                ? lang === 'hi'
                  ? 'वीडियो देखें'
                  : 'Switch back to Video'
                : lang === 'hi'
                ? 'व्हाइटबोर्ड दिखाएँ'
                : 'Show Whiteboard'}
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-[#0b1218] text-white flex flex-col">
      {/* Compact Classroom Top Bar */}
      <header className="h-14 px-4 border-b border-white/10 flex items-center justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <div className="text-sm font-semibold truncate">{room.title}</div>
          <div className="text-[11px] text-slate-400 tabular-nums truncate">
            {room.subject} · {totalParticipants} {t.live.participants.toLowerCase()}
            {room.locked ? ` · ${t.teacher.locked}` : ''}
            {room.recording.active
              ? ` · ${t.live.recordingActive}`
              : room.recording.requested
              ? ` · ${t.live.recordingWaiting} (${consentedCount}/${totalParticipants})`
              : ''}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowBoardMain((v) => !v)}
            className={`min-h-[38px] px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
              showBoardMain ? 'bg-[#0f766e] text-white' : 'bg-white/10 text-slate-200 hover:bg-white/20'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t.live.tabs.board}</span>
          </button>

          {isHost && (
            <button
              type="button"
              onClick={() => sendWs({ type: 'control:toggle_lock', locked: !room.locked })}
              className="min-h-[38px] px-3 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
            >
              {room.locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">
                {room.locked ? t.live.unlockClass : t.live.lockClass}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="lg:hidden min-h-[38px] px-3 rounded-lg bg-white/10 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
          >
            <Users className="w-3.5 h-3.5" />
            <span>{totalParticipants}</span>
          </button>
        </div>
      </header>

      {/* Recording Consent Banner */}
      {room.recording.requested && !isHost && myConsent !== true && (
        <div className="bg-amber-500 text-slate-950 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs font-medium shrink-0">
          <div>
            <strong>{t.live.consentBannerTitle}:</strong> {t.live.consentBannerDesc}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => sendWs({ type: 'recording:consent', agreed: true })}
              className="min-h-[34px] px-3 rounded-lg bg-slate-950 text-white font-semibold"
            >
              {t.live.iConsent}
            </button>
            <button
              type="button"
              onClick={() => sendWs({ type: 'recording:consent', agreed: false })}
              className="min-h-[34px] px-3 rounded-lg bg-white/80 text-slate-950 font-semibold"
            >
              {t.live.declineConsent}
            </button>
          </div>
        </div>
      )}

      {mediaNotice && (
        <div className="bg-slate-800 text-slate-200 px-4 py-1.5 text-xs text-center shrink-0">
          {mediaNotice}
        </div>
      )}

      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[60] bg-slate-900 border border-white/15 text-white px-4 py-2 rounded-xl text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}

      {/* Main Content Stage + Desktop Side Panel */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="flex-1 p-3 sm:p-4 overflow-y-auto flex flex-col">
          {showBoardMain ? (
            <div className="flex-1 min-h-[320px]">
              <WhiteboardCanvas
                strokes={room.strokes}
                canDraw={canDraw}
                isHost={isHost}
                allowStudentDraw={room.allowStudentDraw}
                lang={lang}
                onAddStroke={(stroke) => sendWs({ type: 'wb:stroke', stroke })}
                onClear={() => sendWs({ type: 'wb:clear' })}
                onToggleStudentDraw={(allow) =>
                  sendWs({ type: 'control:toggle_student_draw', allow })
                }
              />
            </div>
          ) : (
            <div
              className={`grid gap-3 flex-1 auto-rows-fr ${
                totalParticipants <= 1
                  ? 'grid-cols-1 max-w-3xl mx-auto w-full'
                  : totalParticipants <= 2
                  ? 'grid-cols-1 md:grid-cols-2'
                  : 'grid-cols-2 lg:grid-cols-3'
              }`}
            >
              {room.participants.map((p) => {
                const isSelf = p.userId === user.id;
                const remoteStream = remoteStreams[p.userId];
                return (
                  <div
                    key={p.userId}
                    className="relative rounded-2xl bg-[#131e28] border border-white/10 overflow-hidden flex items-center justify-center min-h-[180px]"
                  >
                    {isSelf ? (
                      videoOn || screenSharing ? (
                        <video
                          ref={localVideoRef}
                          autoPlay
                          playsInline
                          muted
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-16 h-16 rounded-full bg-[#0f766e]/30 text-teal-200 flex items-center justify-center text-2xl font-bold">
                          {p.name.slice(0, 1).toUpperCase()}
                        </div>
                      )
                    ) : remoteStream && p.videoOn ? (
                      <RemoteVideo stream={remoteStream} />
                    ) : (
                      <div className="w-16 h-16 rounded-full bg-slate-700 text-white flex items-center justify-center text-2xl font-bold">
                        {p.name.slice(0, 1).toUpperCase()}
                      </div>
                    )}

                    <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium truncate">
                        {p.name}
                        {isSelf ? ' (You)' : ''} · {t.roles[p.role]}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {p.handRaised && <Hand className="w-3.5 h-3.5 text-amber-400" />}
                        {p.muted ? (
                          <MicOff className="w-3.5 h-3.5 text-rose-400" />
                        ) : (
                          <Mic className="w-3.5 h-3.5 text-teal-300" />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop Side Panel */}
        <aside className="hidden lg:flex w-80 xl:w-96 border-l border-white/10 shrink-0 flex-col">
          {sideContent}
        </aside>
      </div>

      {/* Mobile Drawer Overlay */}
      {mobileDrawerOpen && (
        <div className="lg:hidden fixed inset-0 z-[70] bg-black/60 flex flex-col justify-end">
          <div className="bg-white rounded-t-3xl h-[75vh] flex flex-col overflow-hidden">
            <div className="px-4 py-2 border-b border-slate-200 flex items-center justify-between text-slate-900">
              <span className="text-sm font-semibold">{room.title}</span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-600"
                aria-label="Close panel"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0">{sideContent}</div>
          </div>
        </div>
      )}

      {/* Compact Control Dock */}
      <footer className="px-3 py-2.5 pb-safe border-t border-white/10 bg-[#0b1218] flex items-center justify-center gap-2 sm:gap-3 overflow-x-auto shrink-0">
        <button
          type="button"
          onClick={toggleMute}
          className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            muted ? 'bg-rose-600 text-white' : 'bg-white/10 hover:bg-white/20 text-white'
          }`}
        >
          {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          <span className="hidden sm:inline">{muted ? t.live.unmute : t.live.mute}</span>
        </button>

        <button
          type="button"
          onClick={toggleVideo}
          className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            !videoOn ? 'bg-rose-600 text-white' : 'bg-white/10 hover:bg-white/20 text-white'
          }`}
        >
          {videoOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
          <span className="hidden sm:inline">{videoOn ? t.live.camOff : t.live.camOn}</span>
        </button>

        {isHost && (
          <button
            type="button"
            onClick={toggleScreenShare}
            className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              screenSharing ? 'bg-[#0f766e] text-white' : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <MonitorUp className="w-4 h-4" />
            <span className="hidden sm:inline">
              {screenSharing ? t.live.stopShare : t.live.shareScreen}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={toggleRaiseHand}
          className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            handRaised ? 'bg-amber-500 text-slate-950' : 'bg-white/10 hover:bg-white/20 text-white'
          }`}
        >
          <Hand className="w-4 h-4" />
          <span className="hidden sm:inline">
            {handRaised ? t.live.lowerHand : t.live.raiseHand}
          </span>
        </button>

        <button
          type="button"
          onClick={toggleLowData}
          className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            lowDataMode ? 'bg-amber-500/20 border border-amber-400/50 text-amber-200' : 'bg-white/10 hover:bg-white/20 text-white'
          }`}
        >
          <WifiOff className="w-4 h-4" />
          <span className="hidden sm:inline">
            {lowDataMode ? t.live.lowDataActive : t.live.lowData}
          </span>
        </button>

        {isHost && (
          <button
            type="button"
            onClick={() => sendWs({ type: 'recording:request', start: !room.recording.requested })}
            className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              room.recording.active
                ? 'bg-rose-600 text-white'
                : room.recording.requested
                ? 'bg-amber-500 text-slate-950'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <Radio className="w-4 h-4" />
            <span className="hidden sm:inline">
              {room.recording.requested ? t.live.stopRecord : t.live.record}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={handleLeaveOrEnd}
          className="min-h-[44px] px-4 rounded-xl bg-rose-700 hover:bg-rose-600 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <PhoneOff className="w-4 h-4" />
          <span>{isHost ? t.live.endClass : t.live.leave}</span>
        </button>
      </footer>
    </div>
  );
}

function RemoteVideo({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.srcObject = stream;
    }
  }, [stream]);
  return <video ref={ref} autoPlay playsInline className="w-full h-full object-cover" />;
}
