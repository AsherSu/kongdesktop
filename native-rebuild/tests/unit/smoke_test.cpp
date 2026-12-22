#include <cassert>

int RunShell(int argc, wchar_t** argv);
int RunMusicHost(int argc, wchar_t** argv);

int main() {
    wchar_t* argv[] = {nullptr};
    (void)argv;
    assert(RunShell(0, argv) == 0);
    assert(RunMusicHost(0, argv) == 0);
    return 0;
}
