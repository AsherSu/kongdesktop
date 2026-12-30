#include "core/ui/original_window_layout.h"

#include <cmath>
#include <cstdlib>
#include <iostream>
#include <limits>

namespace {
void Expect(bool value, const char* message) {
    if (!value) {
        std::cerr << "FAIL: " << message << '\n';
        std::exit(1);
    }
}

void TestBoundsMatchOriginalJavaScript() {
    using kongdesktop::ui::PageBounds;
    struct Case {
        PageBounds workArea;
        PageBounds expected;
    };
    // Golden outputs from history/lume1.0.1/src/kongdesktop-electron-shell/host/windowState.js,
    // calculateMainWindowBounds; DIP inputs preserve display-origin offsets.
    const Case cases[] = {
        {{0, 0, 1920, 1040}, {266, 130, 1387, 780}},
        {{0, 0, 1536, 824}, {218, 103, 1099, 618}},
        {{-1920, -200, 1920, 1040}, {-1654, -70, 1387, 780}},
        {{0, 0, 800, 600}, {100, 131, 600, 338}},
        {{0, 0, 640, 360}, {80, 45, 480, 270}},
        {{0, 0, 1280, 720}, {160, 90, 960, 540}},
        {{10, 20, 1000, 600}, {30, 50, 960, 540}},
        {{0, 0, 1024, 768}, {32, 114, 960, 540}},
        {{0, 0, 341, 199}, {42, 27, 256, 144}},
        {{0, 0, 100, 31}, {29, 24, 41, 23}},
        {{0, 0, 1282, 722}, {160, 90, 962, 541}},
        {{0, 0, 2000, 400}, {733, 50, 533, 300}},
        {{0, 0, 900, 2000}, {112, 810, 675, 380}},
    };
    for (const auto& item : cases) {
        const auto actual = kongdesktop::ui::CalculateOriginalWindowBounds(item.workArea);
        Expect(actual.x == item.expected.x && actual.y == item.expected.y && actual.width == item.expected.width &&
                   actual.height == item.expected.height,
               "window bounds match historical JavaScript golden output");
    }
}

void TestZoomLimitsAndInvalidDimensions() {
    struct Case {
        int width;
        int height;
        double expected;
    };
    const Case cases[] = {
        {1536, 864, 1.0},
        {768, 432, 0.5},
        {3072, 1728, 2.0},
        {100, 100, 0.5},
        {6144, 3456, 2.0},
        {1536, 432, 0.5},
        {768, 1728, 0.5},
        {1152, 648, 0.75},
        {1920, 1040, 1040.0 / 864},
        {1387, 780, 780.0 / 864},
        {1099, 618, 618.0 / 864},
        {0, 864, 1.0},
        {1536, 0, 1.0},
        {-1, 864, 1.0},
        {1536, -1, 1.0},
        {std::numeric_limits<int>::min(), 864, 1.0},
        {std::numeric_limits<int>::max(), std::numeric_limits<int>::max(), 2.0},
    };
    for (const auto& item : cases) {
        Expect(std::abs(kongdesktop::ui::CalculateOriginalZoom(item.width, item.height) - item.expected) < 1e-12,
               "zoom uses smaller DIP ratio, clamp, and invalid-input fallback");
    }
}

void TestManagerBounds() {
    using kongdesktop::ui::PageBounds;
    struct Case {
        PageBounds workArea;
        PageBounds expected;
    };
    const Case cases[] = {
        {{0, 0, 1920, 1040}, {420, 160, 1080, 720}}, {{0, 0, 1536, 824}, {228, 52, 1080, 720}},
        {{0, 0, 2048, 1104}, {484, 192, 1080, 720}}, {{-1920, -200, 1920, 1040}, {-1500, -40, 1080, 720}},
        {{0, 0, 1280, 672}, {160, 16, 960, 640}},    {{0, 0, 800, 600}, {16, 44, 768, 512}},
        {{0, 0, 640, 360}, {74, 16, 492, 328}},      {{0, 0, 2000, 400}, {724, 16, 552, 368}},
        {{0, 0, 900, 2000}, {16, 710, 868, 579}},    {{-500, 50, 1, 1}, {-500, 50, 1, 1}},
        {{10, 20, 0, 800}, {10, 20, 0, 0}},          {{10, 20, 800, -1}, {10, 20, 0, 0}},
    };
    for (const auto& item : cases) {
        const auto actual = kongdesktop::ui::CalculateManagerWindowBounds(item.workArea);
        Expect(actual.x == item.expected.x && actual.y == item.expected.y && actual.width == item.expected.width &&
                   actual.height == item.expected.height,
               "manager opens at 1080x720 or fits proportionally in a smaller work area");
    }
    for (int width = 1; width <= 3840; width += 37) {
        for (int height = 1; height <= 2160; height += 29) {
            const PageBounds work{-1920, -200, width, height};
            const auto actual = kongdesktop::ui::CalculateManagerWindowBounds(work);
            Expect(actual.width > 0 && actual.height > 0 && actual.x >= work.x && actual.y >= work.y &&
                       actual.x + actual.width <= work.x + work.width &&
                       actual.y + actual.height <= work.y + work.height,
                   "manager always stays inside positive work areas, including tiny and portrait screens");
            Expect(actual.width <= 1080 && actual.height <= 720,
                   "large screens never inflate the preferred manager size");
            if (width > 32 && height > 32) {
                Expect(std::abs(actual.width - actual.height * 1.5) <= 1.25,
                       "screen fitting preserves 3:2 within whole-DIP rounding");
                Expect(actual.x - work.x >= 16 && actual.y - work.y >= 16 &&
                           work.x + work.width - actual.x - actual.width >= 16 &&
                           work.y + work.height - actual.y - actual.height >= 16,
                       "screen fitting reserves margins on all four sides");
            }
        }
    }
}

void TestManagerZoom() {
    struct Case {
        int width;
        int height;
        double expected;
    };
    const Case cases[] = {
        {1080, 720, 5.0 / 6.0}, {1296, 864, 1.0},  {960, 640, 20.0 / 27.0}, {768, 512, 16.0 / 27.0}, {492, 328, 0.5},
        {2592, 1728, 2.0},      {6000, 4000, 2.0}, {1080, 432, 0.5},        {0, 720, 1.0},           {1080, -1, 1.0},
    };
    for (const auto& item : cases) {
        Expect(std::abs(kongdesktop::ui::CalculateManagerZoom(item.width, item.height, 75) - item.expected) < 1e-12,
               "manager zoom preserves the design height and readable controls at 3:2");
        Expect(std::abs(kongdesktop::ui::CalculateManagerZoom(item.width, item.height, 25) -
                        item.expected * 2.0 / 3.0) < 1e-12 &&
                   std::abs(kongdesktop::ui::CalculateManagerZoom(item.width, item.height, 101) -
                            item.expected * 4.0 / 3.0) < 1e-12,
               "manager scale clamps to the supported 50-100 range");
    }
}

void TestRestoreAcrossDpiAndWorkAreaChanges() {
    using kongdesktop::ui::PageBounds;
    struct Case {
        PageBounds saved;
        PageBounds oldArea;
        PageBounds currentArea;
        int oldDpi;
        int currentDpi;
        PageBounds expected;
    };
    const Case cases[] = {
        {{100, 100, 960, 540}, {0, 0, 1920, 1040}, {0, 0, 1920, 1040}, 96, 96, {100, 100, 960, 540}},
        {{100, 100, 960, 540}, {0, 0, 1920, 1040}, {0, 0, 1920, 1040}, 96, 144, {150, 150, 1440, 810}},
        {{150, 150, 1440, 810}, {0, 0, 1920, 1040}, {0, 0, 1920, 1040}, 144, 96, {100, 100, 960, 540}},
        {{-1820, -980, 960, 540}, {-1920, -1080, 1920, 1040}, {0, 0, 1920, 1040}, 96, 144, {150, 150, 1440, 810}},
        {{100, 100, 960, 540}, {0, 0, 1920, 1040}, {-1920, -1080, 1920, 1040}, 96, 144, {-1770, -930, 1440, 810}},
        {{100, 100, 1440, 810}, {0, 0, 1920, 1040}, {0, 0, 800, 600}, 96, 96, {0, 100, 800, 450}},
        {{100, 100, 1440, 810}, {0, 0, 1920, 1040}, {0, 0, 1000, 400}, 96, 96, {100, 0, 711, 400}},
        {{1500, 800, 960, 540}, {0, 0, 2560, 1440}, {-1280, 0, 1280, 720}, 96, 96, {-960, 180, 960, 540}},
        {{100, 100, 960, 540}, {0, 0, 1920, 1040}, {0, 0, 1920, 1040}, 0, 144, {150, 150, 1440, 810}},
        {{150, 150, 1440, 810}, {0, 0, 1920, 1040}, {0, 0, 1920, 1040}, 144, -1, {100, 100, 960, 540}},
        {{420, 160, 1080, 720}, {0, 0, 1920, 1040}, {0, 0, 1920, 1040}, 96, 96, {420, 160, 1080, 720}},
        {{100, 100, 1080, 720}, {0, 0, 1920, 1040}, {0, 0, 800, 600}, 96, 96, {0, 67, 800, 533}},
        {{100, 100, 1080, 720}, {0, 0, 1920, 1040}, {0, 0, 1000, 400}, 96, 96, {100, 0, 600, 400}},
        {{-1820, -980, 1080, 720}, {-1920, -1080, 1920, 1040}, {0, 0, 1200, 800}, 96, 144, {0, 0, 1200, 800}},
        {{100, 100, 900, 900}, {0, 0, 1920, 1040}, {-1000, -400, 1000, 400}, 96, 96, {-900, -400, 400, 400}},
    };
    for (const auto& item : cases) {
        const auto actual = kongdesktop::ui::RestoreOriginalWindowBounds(item.saved, item.oldArea, item.currentArea,
                                                                         item.oldDpi, item.currentDpi);
        Expect(actual.x == item.expected.x && actual.y == item.expected.y && actual.width == item.expected.width &&
                   actual.height == item.expected.height,
               "restored bounds follow DPI, monitor origin, and current work-area limits");
        Expect(actual.x >= item.currentArea.x && actual.y >= item.currentArea.y &&
                   actual.x + actual.width <= item.currentArea.x + item.currentArea.width &&
                   actual.y + actual.height <= item.currentArea.y + item.currentArea.height,
               "restored rectangle remains within the current work area");
    }
    const auto invalid = kongdesktop::ui::RestoreOriginalWindowBounds({100, 100, 1080, 720}, {0, 0, 1920, 1040},
                                                                      {-100, 20, 0, 800}, 96, 96);
    Expect(invalid.x == -100 && invalid.y == 20 && invalid.width == 0 && invalid.height == 0,
           "invalid restore work areas return an empty rectangle at their origin");
}
} // namespace

int main() {
    for (const kongdesktop::ui::PageBounds work :
         {kongdesktop::ui::PageBounds{0, 0, 1920, 1040}, kongdesktop::ui::PageBounds{-1920, 0, 1536, 824},
          kongdesktop::ui::PageBounds{0, 0, 800, 600}}) {
        const auto baseline = kongdesktop::ui::CalculateManagerWindowBounds(work);
        for (int percent = 50; percent <= 100; ++percent) {
            const auto size = kongdesktop::ui::ScaleManagerWindowBounds(baseline, percent);
            const double ratio = percent / 75.0;
            Expect(size.x == baseline.x && size.y == baseline.y, "scale preserves the top-left anchor");
            Expect(std::abs(size.width - baseline.width * ratio) <= 0.5 &&
                       std::abs(size.height - baseline.height * ratio) <= 0.5,
                   "window dimensions use one proportional ratio");
            const auto zoom = kongdesktop::ui::CalculateManagerZoom(baseline.width, baseline.height, percent);
            const auto original = kongdesktop::ui::CalculateManagerZoom(baseline.width, baseline.height, 75);
            Expect(std::abs(zoom - original * ratio) < 1e-12,
                   "all text and controls follow the window ratio below the old zoom floor");
            Expect(std::abs(size.width / zoom - baseline.width / original) <= 0.5 / zoom + 1e-9,
                   "logical layout width stays unchanged within physical pixel rounding");
        }
    }
    TestBoundsMatchOriginalJavaScript();
    TestZoomLimitsAndInvalidDimensions();
    TestManagerBounds();
    TestManagerZoom();
    TestRestoreAcrossDpiAndWorkAreaChanges();
    std::cout << "original_window_layout_test: passed\n";
    return 0;
}
