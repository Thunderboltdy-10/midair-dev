/* Updates a running program without a restart. Link with midair_c.dll.lib and put one line into main:
 *
 *     midair_start("updates");
 *
 * From then on, an update that is put into that folder (midair-release makes them) goes live while the program
 * runs. All memory stays where it is. The program has to be compiled with /Zi and linked with /DEBUG /PROFILE. */
#ifndef MIDAIR_H
#define MIDAIR_H
#include <stddef.h>
#ifdef __cplusplus
extern "C" {
#endif
/** Watches a folder for updates, in a thread of its own. They are called 1, 2, … and each builds on the one before. Gives 0 if the name cannot be read. */
__declspec(dllimport) int midair_start(const char *folder);
/** Brings one update in now. Gives 1, or 0 and changes nothing. What happened is written to `said`, which has `room` bytes and may be NULL. */
__declspec(dllimport) int midair_apply(const char *update, char *said, size_t room);
/** How many updates this process has taken. */
__declspec(dllimport) unsigned midair_version(void);
#ifdef __cplusplus
}
#endif
#endif
