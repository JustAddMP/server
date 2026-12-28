// Numeric worker protocol, one request and one complete snapshot per line.
// The JS adapter owns the socket identities, names, scripts and game metadata.
#include "net/server_world.h"
#include <chrono>
#include <iomanip>
#include <iostream>
#include <sstream>

using namespace mc::net;
using Clock = std::chrono::steady_clock;

struct Movement {
    Clock::time_point last = Clock::now();
    double credit = 2;
};

constexpr int capacity = 16;

class Room {
    authority::BasicWorld<capacity> world;
    Movement limits[capacity];
    double speed;
public:
    explicit Room(double maxSpeed) : speed(maxSpeed) {}

    bool apply(std::istream& line) {
        std::string op;
        line >> op;
        if (op == "snapshot") return true;
        int slot;
        if (!(line >> slot) || slot < 0 || slot >= capacity) return false;
        const auto id = static_cast<PlayerId>(slot);
        const auto* p = world.Find(id);
        if (op == "connect") {
            if (p || !world.Connect(id)) return false;
            limits[id] = {};
            return true;
        }
        if (!p) return false;
        int value;
        if (op == "damage") return (line >> value) && world.Damage(id, value);
        if (op == "setHealth") return (line >> value) && world.SetHealth(id, value);
        if (op == "respawn") return !p->health && world.SetHealth(id, 100);
        if (op == "disconnect") { world.Disconnect(id); return true; }
        if (op == "release") { world.Release(id); return true; }
        if (op == "claim") {
            uint64_t entity;
            return (line >> entity >> value) && value >= 0 && value < 8 &&
                   world.Claim(id, entity, static_cast<uint8_t>(value));
        }
        if (op != "move") return false;
        std::array<float,3> pos;
        uint32_t seq;
        if (!(line >> seq >> pos[0] >> pos[1] >> pos[2])) return false;
        const auto now = Clock::now();
        auto& m = limits[id];
        const double allowance = std::min(speed * 0.25 + 2,
            m.credit + speed * std::chrono::duration<double>(now - m.last).count());
        double distance = 0;
        for (size_t i=0; i<3; ++i) {
            const double d = double(pos[i]) - p->position[i];
            distance += d*d;
        }
        distance = std::sqrt(distance);
        if (distance > allowance || !world.Move(id, seq, pos, static_cast<float>(allowance))) return false;
        m = {now, allowance - distance};
        return true;
    }

    void reply(bool ok) const {
        std::cout << "{\"ok\":" << (ok ? "true" : "false") << ",\"revision\":" << world.Revision()
                  << ",\"players\":[";
        bool first = true;
        for (PlayerId i=0; i<capacity; ++i) {
            const auto* p = world.Find(i);
            if (!p) continue;
            if (!first) std::cout << ',';
            first = false;
            std::cout << "{\"id\":" << int(i) << ",\"health\":" << p->health << ",\"entity\":" << p->entity
                      << ",\"seat\":" << int(p->seat) << ",\"seq\":" << p->sequence << ",\"position\":["
                      << p->position[0] << ',' << p->position[1] << ',' << p->position[2] << "]}";
        }
        std::cout << "]}" << std::endl;
    }
};

int main(int argc, char** argv) {
    double speed = 0;
    if (argc != 2 || !(std::istringstream(argv[1]) >> speed) || !(speed > 0 && speed <= 1000)) return 2;
    Room room(speed);
    std::cout << std::setprecision(9);
    std::string raw;
    while (std::getline(std::cin, raw)) {
        std::istringstream request(raw);
        room.reply(room.apply(request));
    }
}
