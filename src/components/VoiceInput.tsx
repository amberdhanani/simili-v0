import { useEffect, useState, useCallback, useRef } from 'react';
import { useLiveAPIContext } from '../contexts/LiveAPIContext';
import { AudioRecorder } from '../lib/audio-recorder';

// Singleton audio recorder manager to prevent StrictMode conflicts
class AudioManager {
  private static instance: AudioManager | null = null;
  private recorder: AudioRecorder | null = null;
  private activeClients = new Set<string>();
  
  static getInstance(): AudioManager {
    if (!AudioManager.instance) {
      AudioManager.instance = new AudioManager();
    }
    return AudioManager.instance;
  }
  
  getRecorder(clientId: string): AudioRecorder {
    this.activeClients.add(clientId);
    if (!this.recorder) {
      console.log('🎙️  CREATING SINGLETON AUDIO RECORDER');
      this.recorder = new AudioRecorder(16000);
    } else {
      console.log('🔄 REUSING SINGLETON AUDIO RECORDER for client', clientId);
    }
    return this.recorder;
  }
  
  releaseClient(clientId: string) {
    this.activeClients.delete(clientId);
    console.log('📤 Client', clientId, 'released. Active clients:', this.activeClients.size);
  }
}

export function VoiceInput() {
  const { client, connected } = useLiveAPIContext();
  const [clientId] = useState(() => Math.random().toString(36).substr(2, 9));
  const [audioRecorder] = useState(() => AudioManager.getInstance().getRecorder(clientId));
  const currentVolumeRef = useRef(0);

  // Voice activity detection threshold
  const VOICE_THRESHOLD = 0.01; // Adjust this value as needed

  const onVolume = useCallback((vol: number) => {
    currentVolumeRef.current = vol;
  }, []);

  useEffect(() => {
    const onData = (base64: string) => {
      const currentVolume = currentVolumeRef.current;
      
      if (connected && currentVolume > VOICE_THRESHOLD) {
        client.sendRealtimeInput([
          {
            mimeType: "audio/pcm;rate=16000",
            data: base64,
          },
        ]);
      }
    };

    // Always recording when connected (ambient mode)
    if (connected && audioRecorder) {
      console.log('🎤 VoiceInput: Starting audio recording...');
      audioRecorder
        .on("data", onData)
        .on("volume", onVolume)
        .start()
        .catch((error) => {
          console.error('Failed to start recording:', error);
        });
    } else if (!connected) {
      console.log('🔇 VoiceInput: Not connected, stopping audio recording...');
      audioRecorder.stop();
    }

    return () => {
      audioRecorder
        .off("data", onData)
        .off("volume", onVolume);
      AudioManager.getInstance().releaseClient(clientId);
    };
  }, [connected, client, audioRecorder, onVolume, clientId]);

  if (!connected) return null;

  // Just show listening status, no button
  return (
    <span className="voice-status-text">
      Pi is listening...
    </span>
  );
}