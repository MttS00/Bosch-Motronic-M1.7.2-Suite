/* Original implementation, MIT license. No TunerPro SDK source is redistributed.
 * ABI field order is described by the TunerPro checksum contract version 1.
 * Scope: map edits on the supplied SW1267357914 profile only; SW591 remains a separate plugin.
 */
#include <stdint.h>
#include <stddef.h>
#ifdef _WIN32
#define EXPORT __declspec(dllexport)
#else
#define EXPORT __attribute__((visibility("default")))
#endif
typedef struct { uint32_t a; uint16_t b,c; uint8_t d[8]; } Id;
typedef struct {
 uint32_t size,contract; Id id; uint32_t count;
 char name[50],description[512],author[100],version[15];
} PluginInfo;
typedef struct {
 uint32_t size; char name[50],description[512],version[15]; uint32_t expected_size;
} ChecksumInfo;
typedef struct {
 uint32_t size,index; uint8_t *data; uint32_t length,start,end,flags;
 uint32_t store,store_bits,store_type,element_bits,element_type;
 void *user; uint32_t user_length;
} Calculation;
_Static_assert(sizeof(PluginInfo)==708,"Plugin info ABI");
_Static_assert(sizeof(ChecksumInfo)==588,"Checksum info ABI");
#if UINTPTR_MAX==0xffffffffu
_Static_assert(sizeof(Calculation)==56,"32-bit calculation ABI");
#endif
static char error_text[256];
static void copy_text(char *out,uint32_t capacity,const char *in) {
 uint32_t i=0;if(!out||!capacity)return;
 while(i+1<capacity&&in[i]){out[i]=in[i];i++;}out[i]=0;
}
static int32_t fail(const char *message) {
 copy_text(error_text,sizeof(error_text),message);return (int32_t)0x80004005u;
}
static uint32_t profile_crc(const uint8_t *data) {
 uint32_t crc=0xffffffffu;
 for(uint32_t i=0;i<32768;i++) {
  if(i==0x1f00||i==0x1f01||(i>=0x4000&&i<0x6000))continue;
  crc^=data[i];
  for(uint32_t bit=0;bit<8;bit++)crc=(crc>>1)^((0u-(crc&1u))&0xedb88320u);
 }
 return ~crc;
}
EXPORT int32_t MMCSGetChecksumPluginInfo(PluginInfo *p) {
 error_text[0]=0;if(!p||p->size!=sizeof(*p))return fail("Unsupported plugin-info structure.");
 p->contract=1;p->count=1;
 p->id=(Id){0x7789c9d9,0x0190,0x4bd2,{0x9e,0x31,0xa1,0x05,0x18,0x79,0x14,0x76}};
 copy_text(p->name,sizeof(p->name),"BMW M1.7.2 276 SW914 Checksum");
 copy_text(p->description,sizeof(p->description),"32 KiB SW1267357914 map edits only. SUM16 with internal-ROM contribution B51F. Stores big-endian at 1F00. Rejects other code profiles; SW591 is unsupported.");
 copy_text(p->author,sizeof(p->author),"BMW M43 reverse-engineering project");
 copy_text(p->version,sizeof(p->version),"1.1.0");return 0;
}
EXPORT int32_t MMCSGetChecksumInfo(uint32_t index,ChecksumInfo *p) {
 error_text[0]=0;if(index||!p||p->size!=sizeof(*p))return fail("Unsupported checksum index or info structure.");
 p->expected_size=32768;
 copy_text(p->name,sizeof(p->name),"SW914 SUM16 - automatic correction");
 copy_text(p->description,sizeof(p->description),"sum(BIN[0000..1EFF])+sum(BIN[2000..7FFF])+B51F modulo 65536; checksum at 1F00/1F01, high byte first. Requires the verified SW914 code/ID profile.");
 copy_text(p->version,sizeof(p->version),"1.1.0");return 0;
}
EXPORT int32_t MMCSCalculateChecksum(Calculation *p) {
 error_text[0]=0;
 if(!p||p->size!=sizeof(*p))return fail("Unsupported checksum calculation structure.");
 if(p->index)return fail("Unsupported checksum calculator index.");
 if(!p->data||p->length!=32768)return fail("Expected one 32768-byte SW914 BIN; doubled 64 KiB files are unsupported.");
 /* Region/store/element hints are optional in the host contract. This
  * profile defines its own ranges and storage, so ignore these hints.
  * All validation precedes writes. Calibration and ECM compensation padding
  * 4000..5FFF may vary; protected code and identification must match. */
 if(profile_crc(p->data)!=0x06a84d98u)return fail("Unrecognized code/ID profile. Only the reference SW1267357914 map-edit profile is supported; SW591 and code patches are rejected.");
 uint32_t sum=0xb51f;
 for(uint32_t i=0;i<0x1f00;i++)sum+=p->data[i];
 for(uint32_t i=0x2000;i<0x8000;i++)sum+=p->data[i];
 p->data[0x1f00]=(uint8_t)(sum>>8);p->data[0x1f01]=(uint8_t)sum;
 return 0;
}
EXPORT int32_t MMCSGetLastErrorMessage(char *out,uint32_t capacity) {
 if(!out||!capacity)return (int32_t)0x80070057u;
 copy_text(out,capacity,error_text);return 0;
}
