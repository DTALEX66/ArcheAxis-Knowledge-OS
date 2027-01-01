// Synthetic arithmetic, no model, user data, or network.
#include <oneapi/dnnl/dnnl.hpp>
#include <cstdint>
#include <cmath>
#include <iostream>
#include <unordered_map>
using namespace dnnl;
int main() {
    engine eng(engine::kind::cpu, 0);
    stream s(eng);
    auto f = memory::data_type::f32;
    auto ab = memory::format_tag::ab;
    memory::desc a({1, 2}, f, ab), b({2, 1}, f, ab), c({1, 1}, f, ab);
    float x[2] = {2.0f, -3.0f}, y[2] = {4.0f, 5.0f}, z[1] = {0.0f};
    memory mx(a, eng, x), my(b, eng, y), mz(c, eng, z);
    matmul(matmul::primitive_desc(eng, a, b, c)).execute(s,
        {{DNNL_ARG_SRC, mx}, {DNNL_ARG_WEIGHTS, my}, {DNNL_ARG_DST, mz}});
    s.wait();
    if (std::fabs(z[0] + 7.0f) > 0.00001f) return 1;
    auto i8 = memory::data_type::s8, i32 = memory::data_type::s32;
    memory::desc ia({1, 2}, i8, ab), ib({2, 1}, i8, ab), ic({1, 1}, i32, ab);
    std::int8_t ix[2] = {2, -3}, iy[2] = {4, 5};
    std::int32_t iz[1] = {0};
    memory mix(ia, eng, ix), miy(ib, eng, iy), miz(ic, eng, iz);
    matmul(matmul::primitive_desc(eng, ia, ib, ic)).execute(s,
        {{DNNL_ARG_SRC, mix}, {DNNL_ARG_WEIGHTS, miy}, {DNNL_ARG_DST, miz}});
    s.wait();
    if (iz[0] != -7) return 2;
    std::cout << "oneDNN physical donor synthetic matmul: F32=-7, S8xS8>S32=-7 PASS\n";
    return 0;
}
