/* AAOS single fixed-text native HTTPS POST, private C shim.
 * No process execution, credential source, TLS override, URL discovery or retry.
 * Caller supplies one already-authorized URL + exact checked DNS pin.
 */
#include <curl/curl.h>
#include <stdint.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <limits.h>
#include <stdio.h>

enum { OK=0, NETWORK=1, TIMEOUT=2, CANCELLED=3, LIMIT=4, BAD_RESPONSE=5, AUTH=6, FORBIDDEN=7, PAYMENT=8, RATE=9, UNAVAILABLE=10 };
typedef int (*cancel_fn)(void *);
struct transfer {
    unsigned char *body; size_t length, cap, header_bytes;
    int has_type, has_encoding, has_length, has_transfer, invalid, over_limit, canceled, status_line;
    size_t declared; cancel_fn cancel; void *ctx;
};
static int starts(const char *p,size_t n,const char *prefix) { size_t m=strlen(prefix);return n>=m&&!strncasecmp(p,prefix,m); }
static size_t trim_end(const char *p,size_t n) { while(n&&(p[n-1]=='\r'||p[n-1]=='\n'||p[n-1]==' '||p[n-1]=='\t'))n--;return n; }
static size_t body_cb(char *p,size_t size,size_t num,void *opaque){
    struct transfer *t=opaque;
    if(size&&num>SIZE_MAX/size){t->over_limit=1;return 0;}
    size_t n=size*num;
    if(n>t->cap-t->length){t->over_limit=1;return 0;}
    memcpy(t->body+t->length,p,n);t->length+=n;return n;
}
static size_t header_cb(char *p,size_t size,size_t num,void *opaque){
    struct transfer *t=opaque;
    if(size&&num>SIZE_MAX/size){t->over_limit=1;return 0;}
    size_t n=size*num;
    if(n>32768-t->header_bytes){t->over_limit=1;return 0;}t->header_bytes+=n;
    if(memchr(p,0,n)){t->invalid=1;return 0;}
    if(starts(p,n,"HTTP/")){if(t->status_line++){t->invalid=1;return 0;}return n;}
    size_t end=trim_end(p,n);
    if(!end)return n;
    if(p[0]==' '||p[0]=='\t'){t->invalid=1;return 0;}
    char *colon=memchr(p,':',end);
    if(!colon){t->invalid=1;return 0;}
    size_t key=(size_t)(colon-p);const char *value=colon+1;
    while(value<p+end&&(*value==' '||*value=='\t'))value++;
    size_t v=(size_t)(p+end-value);
    if(key==12&&starts(p,key,"Content-Type")){
        if(t->has_type++){t->invalid=1;return 0;}
        /* Exactly the MIME type; optional parameters only after semicolon. */
        if(v<16||strncasecmp(value,"application/json",16)||(v>16&&value[16]!=';')){t->invalid=1;return 0;}
    } else if(key==16&&starts(p,key,"Content-Encoding")){
        if(t->has_encoding++||v!=8||strncasecmp(value,"identity",8)){t->invalid=1;return 0;}
    } else if(key==14&&starts(p,key,"Content-Length")){
        if(t->has_length++||t->has_transfer||!v){t->invalid=1;return 0;}
        size_t m=0;
        for(size_t i=0;i<v;i++){
            unsigned char c=(unsigned char)value[i];if(c<'0'||c>'9'){t->invalid=1;return 0;}
            if(m>(SIZE_MAX-(c-'0'))/10){t->over_limit=1;return 0;}m=m*10+(c-'0');
        }
        if(m>t->cap){t->over_limit=1;return 0;}t->declared=m;
    } else if(key==17&&starts(p,key,"Transfer-Encoding")){
        if(t->has_transfer++||t->has_length||v!=7||strncasecmp(value,"chunked",7)){t->invalid=1;return 0;}
    }
    return n;
}
static int progress_cb(void *opaque,curl_off_t dlt,curl_off_t dln,curl_off_t ult,curl_off_t uln){
    (void)dlt;(void)dln;(void)ult;(void)uln;struct transfer *t=opaque;
    if(t->cancel&&t->cancel(t->ctx)){t->canceled=1;return 1;}return 0;
}
/* System libcurl initialization is called from Rust Once before use. */
int aaos_curl_init(void){return curl_global_init(CURL_GLOBAL_DEFAULT)==CURLE_OK;}
static int append(struct curl_slist **list,const char *s){struct curl_slist *n=curl_slist_append(*list,s);if(!n)return 0;*list=n;return 1;}
static void erase(void *p,size_t n){volatile unsigned char *x=p;while(n--)*x++=0;}
int aaos_https_post(const char *url,const char *resolve,const char *auth,
                    const unsigned char *input,size_t input_len, long timeout_ms,
                    unsigned char *output,size_t cap,size_t *out_len,cancel_fn cancel,void *ctx
#ifdef AAOS_SYNTHETIC_TLS_TEST
                    ,const char *test_ca
#endif
                    ){
    if(!url||!resolve||!auth||!input||!output||!out_len||!input_len||input_len>192000||!cap||cap>1048576||timeout_ms<1||timeout_ms>60000)return NETWORK;
    *out_len=0;
    if(cancel&&cancel(ctx))return CANCELLED;
    struct transfer t={0};t.body=output;t.cap=cap;t.cancel=cancel;t.ctx=ctx;
    CURL *h=curl_easy_init();struct curl_slist *headers=NULL,*pins=NULL;int result=NETWORK;
    if(!h)return NETWORK;
    if(!append(&headers,"Accept: application/json")||!append(&headers,"Content-Type: application/json")||
       !append(&headers,"Accept-Encoding: identity")||!append(&headers,"Expect:")||!append(&headers,auth)||
       !append(&pins,resolve))goto done;
#define SET(option,value) do {if(curl_easy_setopt(h,option,value)!=CURLE_OK)goto done;} while(0)
    SET(CURLOPT_URL,url);SET(CURLOPT_RESOLVE,pins);SET(CURLOPT_HTTPHEADER,headers);
    SET(CURLOPT_PROTOCOLS,(long)CURLPROTO_HTTPS);SET(CURLOPT_REDIR_PROTOCOLS,(long)CURLPROTO_HTTPS);
    SET(CURLOPT_PROXY,"");SET(CURLOPT_NOPROXY,"*");SET(CURLOPT_FOLLOWLOCATION,0L);SET(CURLOPT_MAXREDIRS,0L);
    SET(CURLOPT_HTTP_VERSION,(long)CURL_HTTP_VERSION_1_1);
    SET(CURLOPT_SSL_VERIFYPEER,1L);SET(CURLOPT_SSL_VERIFYHOST,2L);
    SET(CURLOPT_SSLVERSION,(long)CURL_SSLVERSION_TLSv1_2);
    SET(CURLOPT_FRESH_CONNECT,1L);SET(CURLOPT_FORBID_REUSE,1L);SET(CURLOPT_NOSIGNAL,1L);
    SET(CURLOPT_CONNECTTIMEOUT_MS,timeout_ms);SET(CURLOPT_TIMEOUT_MS,timeout_ms);
    SET(CURLOPT_POST,1L);SET(CURLOPT_POSTFIELDS,input);SET(CURLOPT_POSTFIELDSIZE,(long)input_len);
    SET(CURLOPT_WRITEFUNCTION,body_cb);SET(CURLOPT_WRITEDATA,&t);
    SET(CURLOPT_HEADERFUNCTION,header_cb);SET(CURLOPT_HEADERDATA,&t);
    SET(CURLOPT_NOPROGRESS,0L);SET(CURLOPT_XFERINFOFUNCTION,progress_cb);SET(CURLOPT_XFERINFODATA,&t);
#ifdef AAOS_SYNTHETIC_TLS_TEST
    /* Private test harness only. Production compilation has no CA argument. */
    if(test_ca)SET(CURLOPT_CAINFO,test_ca);
#endif
    if(cancel&&cancel(ctx)){result=CANCELLED;goto done;}
    CURLcode code=curl_easy_perform(h);long status=0;
    if(t.canceled){result=CANCELLED;goto done;}
    if(t.over_limit){result=LIMIT;goto done;}
    if(t.invalid){result=BAD_RESPONSE;goto done;}
    if(code==CURLE_OPERATION_TIMEDOUT){result=TIMEOUT;goto done;}
    if(code!=CURLE_OK)goto done;
    if(curl_easy_getinfo(h,CURLINFO_RESPONSE_CODE,&status)!=CURLE_OK)goto done;
    if(status==401){result=AUTH;goto done;}if(status==403){result=FORBIDDEN;goto done;}
    if(status==402){result=PAYMENT;goto done;}if(status==429){result=RATE;goto done;}
    if(status>=500){result=UNAVAILABLE;goto done;}
    if(status<200||status>=300||!t.has_type||!t.status_line||(t.has_length&&t.declared!=t.length)){result=BAD_RESPONSE;goto done;}
    *out_len=t.length;result=OK;
done:
    /* libcurl copied the header into its slist; scrub our application-owned copy
       after handle cleanup; backend internal TLS copies are not under AAOS control. */
    curl_easy_cleanup(h);for(struct curl_slist *hnode=headers;hnode;hnode=hnode->next)if(hnode->data)erase(hnode->data,strlen(hnode->data));
    curl_slist_free_all(headers);curl_slist_free_all(pins);
    if(result!=OK){erase(output,t.length);*out_len=0;}
    return result;
#undef SET
}
