/**
 * Copyright 2024 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GenAILiveClient } from "../lib/genai-live-client";
import { LiveClientOptions } from "../types";
import { AudioStreamer } from "../lib/audio-streamer";
import { audioContext } from "../lib/utils";
import VolMeterWorket from "../lib/worklets/vol-meter";
import { LiveConnectConfig } from "@google/genai";

export type UseLiveAPIResults = {
  client: GenAILiveClient;
  setConfig: (config: LiveConnectConfig) => void;
  config: LiveConnectConfig;
  model: string;
  setModel: (model: string) => void;
  connected: boolean;
  connect: (overrideConfig?: LiveConnectConfig) => Promise<void>;
  disconnect: () => Promise<void>;
  volume: number;
};

export function useLiveAPI(options: LiveClientOptions): UseLiveAPIResults {
  const client = useMemo(() => new GenAILiveClient(options), [options]);
  const audioStreamerRef = useRef<AudioStreamer | null>(null);

  const [model, setModel] = useState<string>("gemini-2.0-flash-live-001");
  const [config, setConfig] = useState<LiveConnectConfig>({});
  const [connected, setConnected] = useState(false);
  const [volume, setVolume] = useState(0);

  // register audio for streaming server -> speakers
  useEffect(() => {
    if (!audioStreamerRef.current) {
      audioContext({ id: "audio-out" }).then((audioCtx: AudioContext) => {
        audioStreamerRef.current = new AudioStreamer(audioCtx);
        audioStreamerRef.current
          .addWorklet<any>("vumeter-out", VolMeterWorket, (ev: any) => {
            setVolume(ev.data.volume);
          })
          .then(() => {
            // Successfully added worklet
          });
      });
    }
  }, [audioStreamerRef]);

  useEffect(() => {
    const onOpen = () => {
      setConnected(true);
    };

    const onClose = () => {
      setConnected(false);
    };

    const onError = (error: ErrorEvent) => {
      console.error("error", error);
    };

    const stopAudioStreamer = () => audioStreamerRef.current?.stop();

    const onAudio = (data: ArrayBuffer) =>
      audioStreamerRef.current?.addPCM16(new Uint8Array(data));

    client
      .on("error", onError)
      .on("open", onOpen)
      .on("close", onClose)
      .on("interrupted", stopAudioStreamer)
      .on("audio", onAudio);

    return () => {
      client
        .off("error", onError)
        .off("open", onOpen)
        .off("close", onClose)
        .off("interrupted", stopAudioStreamer)
        .off("audio", onAudio)
        .disconnect();
    };
  }, [client]);

  const connect = useCallback(async (overrideConfig?: LiveConnectConfig) => {
    const actualConfig = overrideConfig || config;
    console.log('LiveAPI connect called, config:', actualConfig);
    console.log('Model:', model);
    console.log('🔧 TOOLS BEING SENT TO GEMINI:', actualConfig?.tools);
    
    // Debug: Log the full tool declarations
    if (actualConfig?.tools && actualConfig.tools[0]?.functionDeclarations) {
      console.log('🔍 FULL FUNCTION DECLARATIONS:', JSON.stringify(actualConfig.tools[0].functionDeclarations, null, 2));
      
      // Check specifically for advance_slide
      const advanceSlide = actualConfig.tools[0].functionDeclarations.find((fn: any) => fn.name === 'advance_slide');
      if (advanceSlide) {
        console.log('✅ ADVANCE_SLIDE TOOL FOUND:', JSON.stringify(advanceSlide, null, 2));
      } else {
        console.log('❌ ADVANCE_SLIDE TOOL NOT FOUND!');
      }
    }
    
    if (!actualConfig) {
      throw new Error("config has not been set");
    }
    // Check if config has required properties
    if (!actualConfig.systemInstruction || !actualConfig.tools) {
      console.warn('Config may be incomplete:', actualConfig);
    }
    
    // Only disconnect if not already connected - maintain session continuity
    if (client.status === "connected") {
      console.log('Already connected, maintaining session');
      return;
    }
    
    console.log('About to call client.connect...');
    await client.connect(model, actualConfig);
    console.log('client.connect completed');
  }, [client, config, model]);

  const disconnect = useCallback(async () => {
    client.disconnect();
    setConnected(false);
  }, [setConnected, client]);

  return {
    client,
    config,
    setConfig,
    model,
    setModel,
    connected,
    connect,
    disconnect,
    volume,
  };
}
