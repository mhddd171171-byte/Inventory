import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
const rpc=vi.hoisted(()=>vi.fn());
vi.mock('../src/api',()=>({call:rpc}));
import {OpenAiVoice} from '../src/openaiVoice';
let channel:FakeChannel,pc:FakePeer;
class FakeChannel {
 readyState='open';sent:any[]=[];onopen?:()=>void;onmessage?:(e:any)=>void;onerror?:()=>void;
 send(s:string){this.sent.push(JSON.parse(s));}close(){this.readyState='closed';}
 event(e:any){this.onmessage?.({data:JSON.stringify(e)});}
}
class FakePeer {
 connectionState='connected';ontrack?:any;onconnectionstatechange?:any;closed=false;
 constructor(){pc=this;}addTrack(){}createDataChannel(){channel=new FakeChannel();return channel;}
 async createOffer(){return {sdp:'v=0\r\nfixture'};}async setLocalDescription(){}async setRemoteDescription(){channel.onopen?.();}
 close(){this.closed=true;}
}
const stop=vi.fn(),pause=vi.fn(),events=()=>({phase:vi.fn(),question:vi.fn(),answer:vi.fn(),error:vi.fn(),ended:vi.fn()});
const flush=async()=>{await Promise.resolve();await Promise.resolve();await Promise.resolve();};
beforeEach(()=>{
 vi.useFakeTimers();rpc.mockReset();stop.mockReset();pause.mockReset();
 vi.stubGlobal('navigator',{mediaDevices:{getUserMedia:vi.fn().mockResolvedValue({getTracks:()=>[{stop}]})}});
 vi.stubGlobal('RTCPeerConnection',FakePeer);
 vi.stubGlobal('Audio',class{autoplay=false;srcObject=null;pause=pause;play=vi.fn().mockResolvedValue(undefined);});
 rpc.mockImplementation((action:string)=>action==='assistant_realtime_connect'?Promise.resolve({sdp:'v=0\r\nanswer'}):Promise.resolve({text:'Five units available.',brief_text:'5 units available.'}));
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
describe('OpenAI voice safeguards',()=>{
 it('sends each transcript through approved assistant and speaks only its reply',async()=>{
  const e=events(),v=new OpenAiVoice('session',e);await v.start('ar');
  channel.event({type:'conversation.item.input_audio_transcription.completed',item_id:'a',transcript:'كم عندنا؟'});await flush();
  expect(rpc).toHaveBeenCalledWith('assistant_ask',{session_id:'session',question:'كم عندنا؟'});
  const response=channel.sent.find(x=>x.type==='response.create').response;
  expect(response.conversation).toBe('none');expect(response.input[0].content[0].text).toBe(JSON.stringify({approved_reply:'5 units available.'}));
  expect(JSON.stringify(response)).not.toContain('كم عندنا');v.stop();
 });
 it('interrupts speech immediately and ignores a stale pending answer',async()=>{
  let resolve!:(v:unknown)=>void;rpc.mockImplementation(a=>a==='assistant_realtime_connect'?Promise.resolve({sdp:'v=0'}):new Promise(r=>{resolve=r;}));
  const e=events(),v=new OpenAiVoice('s',e);await v.start('auto');
  channel.event({type:'conversation.item.input_audio_transcription.completed',item_id:'1',transcript:'stock'});await flush();
  channel.event({type:'input_audio_buffer.speech_started'});resolve({text:'Stale answer'});await flush();
  expect(channel.sent.some(x=>x.type==='output_audio_buffer.clear')).toBe(true);
  expect(channel.sent.some(x=>x.type==='response.create')).toBe(false);expect(e.answer).not.toHaveBeenCalled();v.stop();
 });
 it('cancels active output on barge-in',async()=>{
  const v=new OpenAiVoice('s',events());await v.start('en');channel.event({type:'conversation.item.input_audio_transcription.completed',item_id:'1',transcript:'hi'});await flush();
  channel.event({type:'input_audio_buffer.speech_started'});expect(channel.sent.some(x=>x.type==='response.cancel')).toBe(true);v.stop();
 });
 it('does not answer a late transcript while a newer utterance is in progress',async()=>{
  const e=events(),v=new OpenAiVoice('s',e);await v.start('auto');
  channel.event({type:'input_audio_buffer.speech_started',item_id:'old'});
  channel.event({type:'input_audio_buffer.speech_started',item_id:'new'});
  channel.event({type:'conversation.item.input_audio_transcription.completed',item_id:'old',transcript:'Old question'});await flush();
  expect(e.question).not.toHaveBeenCalled();
  channel.event({type:'conversation.item.input_audio_transcription.completed',item_id:'new',transcript:'New question'});await flush();
  expect(e.question).toHaveBeenCalledWith('New question');v.stop();
 });
 it('deduplicates transcripts and closes microphone, peer and audio',async()=>{
  const e=events(),v=new OpenAiVoice('s',e);await v.start('auto');const event={type:'conversation.item.input_audio_transcription.completed',item_id:'same',transcript:'hello'};
  channel.event(event);channel.event(event);await flush();expect(e.question).toHaveBeenCalledTimes(1);
  v.stop();v.stop();expect(stop).toHaveBeenCalledTimes(1);expect(pc.closed).toBe(true);expect(pause).toHaveBeenCalledTimes(1);expect(e.ended).toHaveBeenCalledTimes(1);
 });
 it('releases microphone if ended while connection is still pending',async()=>{
  let resolve!:(v:unknown)=>void;rpc.mockImplementation(()=>new Promise(r=>{resolve=r;}));
  const v=new OpenAiVoice('s',events()),starting=v.start('auto');await flush();v.stop();resolve({sdp:'v=0'});await starting;expect(stop).toHaveBeenCalledTimes(1);expect(pc.closed).toBe(true);
 });
 it('handles API errors and bounds unattended sessions',async()=>{
  const e=events(),v=new OpenAiVoice('s',e);await v.start('auto');channel.event({type:'error',error:{message:'secret internal details'}});
  expect(e.error).toHaveBeenCalledTimes(1);expect(String(e.error.mock.calls[0][0])).not.toContain('secret');expect(stop).toHaveBeenCalledTimes(1);
  const second=new OpenAiVoice('s2',events());await second.start('auto');vi.advanceTimersByTime(15*60*1000);expect(pc.closed).toBe(true);
 });
});
