#if defined(__APPLE__)
#define _DARWIN_C_SOURCE 1
#endif
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <signal.h>
#include <string.h>
#include <sys/types.h>
#include <sys/wait.h>

/* Inspect without reaping: keep the direct child's pid reserved until group cleanup. */
int aak_child_exit_pending(int child_pid) {
    siginfo_t result;
    if (child_pid <= 1) return -1;
    memset(&result, 0, sizeof(result));
    int status;
    do { status = waitid(P_PID, (id_t)child_pid, &result, WEXITED | WNOHANG | WNOWAIT); }
    while (status == -1 && errno == EINTR);
    if (status == -1) return -1;
    return result.si_pid == 0 ? 0 : (result.si_pid == child_pid ? 1 : -1);
}

/* Never signal from a remembered pid after the child has been reaped. */
int aak_cleanup_owned_group(int child_pid) {
    if (aak_child_exit_pending(child_pid) < 0) return -1;
    int status;
    do { status = kill((pid_t)-child_pid, SIGKILL); } while (status == -1 && errno == EINTR);
    return status == 0 ? 1 : (errno == ESRCH ? 0 : -1);
}

#if defined(__APPLE__)
#include <fcntl.h>
#include <sys/mount.h>
#include <sys/stat.h>
#include <unistd.h>
/* Product data must be a local held directory owned by the launching user. */
int aak_macos_owned_local_data(const char *path) {
    int fd = open(path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (fd < 0) return 0;
    struct stat info; struct statfs volume;
    int ok = fstat(fd, &info) == 0 && S_ISDIR(info.st_mode) && info.st_uid == geteuid()
        && (info.st_mode & 0022) == 0 && fstatfs(fd, &volume) == 0 && (volume.f_flags & MNT_LOCAL) != 0;
    close(fd);
    return ok;
}
#endif
#include <dirent.h>
#include <sys/stat.h>
#include <unistd.h>
#include <fcntl.h>
/* Private inherited, close-on-exec descriptor pair. Only Core's read end is inherited. */
int aak_private_lease(int *ends){
    if(pipe(ends)!=0)return -1;
    if(fcntl(ends[0],F_SETFD,FD_CLOEXEC)<0||fcntl(ends[1],F_SETFD,FD_CLOEXEC)<0){close(ends[0]);close(ends[1]);return -1;}return 0;
}
int aak_child_inherit_lease(int fd){return fd>=3?fcntl(fd,F_SETFD,0):-1;}
static int owned_dir(int fd,int strict){struct stat st;
    if(fstat(fd,&st)<0||!S_ISDIR(st.st_mode)||st.st_uid!=geteuid()||(st.st_mode&(strict?0077:0022)))return 0;
#if defined(__APPLE__)
    struct statfs v;if(fstatfs(fd,&v)!=0||!(v.f_flags&MNT_LOCAL))return 0;
#endif
    return 1;
}
int aak_prepare_data_dir(const char *parent_path,int create,int *created){
    const char *name="com.archeaxis.workspace";*created=0;
    int parent=open(parent_path,O_RDONLY|O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);
    if(parent<0||!owned_dir(parent,0)){if(parent>=0)close(parent);return -1;}
    if(create){if(mkdirat(parent,name,0700)==0){*created=1;if(fsync(parent)!=0){close(parent);return -1;}}else if(errno!=EEXIST){close(parent);return -1;}}
    int fd=openat(parent,name,O_RDONLY|O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);struct stat a,b;
    int ok=fd>=0&&owned_dir(fd,1)&&fstat(parent,&a)==0&&fstat(fd,&b)==0&&a.st_dev==b.st_dev;
    close(parent);if(!ok){if(fd>=0)close(fd);return -1;}return fd;
}
static const char *name_of(int kind){switch(kind){case 0:return ".aaos-mac-device-v1";case 1:return ".aaos-mac-workspace-v1";case 2:return "archeaxis.sqlite";default:return NULL;}}
int aak_data_member_state(int root,int kind){const char *name=name_of(kind);struct stat st;
    if(!name||!owned_dir(root,1))return -1;
    if(fstatat(root,name,&st,AT_SYMLINK_NOFOLLOW)!=0)return errno==ENOENT?0:-1;
    if(!S_ISREG(st.st_mode)||st.st_nlink!=1||st.st_uid!=geteuid()||(st.st_mode&0022)||(kind!=2&&(st.st_mode&0077))) return -1;
    return 1;}
int aak_open_identity(int root,int kind,int create){const char *name=name_of(kind);if(kind<0||kind>1||!name||!owned_dir(root,1))return -1;
    int fd=create?openat(root,name,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW|O_CLOEXEC,0600):openat(root,name,O_RDONLY|O_NOFOLLOW|O_CLOEXEC);
    if(fd<0)return -1;
    struct stat st;if(fstat(fd,&st)!=0||!S_ISREG(st.st_mode)||st.st_nlink!=1||st.st_uid!=geteuid()||(st.st_mode&0077)){close(fd);return -1;}return fd;}
int aak_data_only(int root,int marker){int fd=openat(root,".",O_RDONLY|O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);if(fd<0)return -1;
    DIR *dir=fdopendir(fd);if(!dir){close(fd);return -1;}int result=1;errno=0;struct dirent *entry;
    while((entry=readdir(dir))!=NULL){if(strcmp(entry->d_name,".")&&strcmp(entry->d_name,"..")&&(!marker||strcmp(entry->d_name,".aaos-mac-device-v1"))){result=0;break;}}
    if(errno)result=-1;
    closedir(dir);return result;}
int aak_sync_data(int root){return fsync(root);}
