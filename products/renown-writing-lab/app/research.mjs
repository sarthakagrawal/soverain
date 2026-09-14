export class FrozenResearchProvider{
 constructor(fixture){this.fixture=fixture;this.id='frozen-original-passages';}
 async research(query){const words=query.toLowerCase().match(/[a-z]{3,}/g)||[];const results=this.fixture.passages.filter(p=>words.some(w=>(p.title+' '+p.text+' '+p.concepts.join(' ')).toLowerCase().includes(w))).map(p=>({...p,provider:this.id,relationship:'retrieved passage; support for the requested claim is not established'}));return {status:results.length?'passages-found':'needs-external-evidence',results,contradictions:['Relevance and conflicting evidence still require assessment.']};}
}
export class OriginalReadingProvider{
 id='original-url';
 async research(query){const match=query.match(/https:\/\/[^\s<>]+/);if(!match)return null;const url=new URL(match[0]);const hosts=['www.archives.gov','www.gutenberg.org','www.congress.gov','www.govinfo.gov','www.nist.gov','arxiv.org'];if(!hosts.includes(url.hostname)||url.port||url.username||url.password) return {status:'needs-source-provider',results:[],contradictions:['This domain needs an approved source connector. Open the original in your browser.']};
 const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error('Original source returned '+response.status);if(!response.headers.get('content-type')?.includes('text/html'))return {status:'needs-fulltext-reader',results:[{title:url.hostname,url:url.href,access:'metadata-only',text:'',locator:'Original URL',edition:'unresolved',retrievedAt:new Date().toISOString()}],contradictions:['A document reader is required; no full text was extracted.']};
 const bytes=await response.text();if(bytes.length>3e6)throw Error('Source exceeds reader limit');const paragraphs=[...bytes.matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/gi)].map(x=>x[1].replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&nbsp;/g,' ').replace(/\s+/g,' ').trim()).filter(x=>x.length>80&&!/cookie|copyright|subscribe/i.test(x));const text=paragraphs[0]?.split(/\s+/).slice(0,24).join(' ')||'';return {status:text?'passages-found':'needs-fulltext-reader',results:[{id:crypto.randomUUID(),title:url.hostname,url:url.href,originalUrl:url.href+(text?'#:~:text='+encodeURIComponent(text):''),text,locator:'First extracted prose paragraph; text selector supplied',edition:'Web edition at retrieval; historical edition unresolved',retrievedAt:new Date().toISOString(),access:text?'excerpt-from-retrieved-html':'metadata-only',support:'Unassessed',provider:this.id}],contradictions:['Edition, relevance, and contradictory sources remain unverified.']};
 }
}
export class ResearchBroker{
 constructor(providers){this.providers=providers;}
 async run(query){for(const provider of this.providers){const result=await provider.research(query);if(result)return result;}return {status:'needs-external-evidence',results:[],contradictions:['No provider could retrieve original material.']};}
}
