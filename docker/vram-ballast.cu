// Belegt so viel GPU-Speicher, dass nur noch ZIEL_FREI_MIB frei bleiben, und hält ihn bis zum Beenden.
// Damit verhält sich eine große Karte beim Laden des Modells wie eine kleine (Simulation, compose.sim.yaml).
#include <cuda_runtime.h>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <unistd.h>
#include <vector>

static volatile sig_atomic_t ende = 0;

static long frei_mib() {
  size_t frei = 0, gesamt = 0;
  cudaMemGetInfo(&frei, &gesamt);
  return static_cast<long>(frei >> 20);
}

int main() {
  const char* z = std::getenv("ZIEL_FREI_MIB");
  const long ziel = z ? std::atol(z) : 2900;
  signal(SIGTERM, [](int) { ende = 1; });
  signal(SIGINT, [](int) { ende = 1; });

  if (cudaFree(nullptr) != cudaSuccess) {
    std::fprintf(stderr, "vram-ballast: keine GPU erreichbar\n");
    return 1;
  }
  size_t frei = 0, gesamt = 0;
  cudaMemGetInfo(&frei, &gesamt);
  std::printf("vram-ballast: GPU %ld MiB, frei %ld MiB, Ziel frei %ld MiB\n", static_cast<long>(gesamt >> 20), frei_mib(), ziel);

  if (frei_mib() < ziel) {
    std::fprintf(stderr, "vram-ballast: nur %ld MiB frei, die Simulation braucht %ld. Läuft noch etwas anderes auf der GPU?\n", frei_mib(), ziel);
    return 1;
  }

  // In Stücken belegen, damit Fragmentierung nicht stört; das letzte Stück genau passend
  std::vector<void*> bloecke;
  auto belegen = [&](long mib) {
    while (mib > 0) {
      const size_t stueck = static_cast<size_t>(mib > 256 ? 256 : mib) << 20;
      void* p = nullptr;
      if (cudaMalloc(&p, stueck) != cudaSuccess) break;
      cudaMemset(p, 0, stueck);  // wirklich belegen, nicht nur reservieren
      bloecke.push_back(p);
      mib -= static_cast<long>(stueck >> 20);
    }
    cudaDeviceSynchronize();
  };
  belegen(frei_mib() - ziel);
  long zuletzt = frei_mib();
  std::printf("vram-ballast: %zu Blöcke belegt, frei jetzt %ld MiB\n", bloecke.size(), zuletzt);
  std::fflush(stdout);
  if (FILE* f = std::fopen("/tmp/ballast-bereit", "w")) std::fclose(f);

  // Gibt ein anderes Programm Speicher frei, diesen nachbelegen, damit dem Modell nie mehr als das Ziel bleibt.
  // Sinkt der freie Speicher (das Modell lädt), ist das der neue Stand.
  while (!ende) {
    sleep(1);
    const long jetzt = frei_mib();
    if (jetzt > zuletzt + 32) {
      belegen(jetzt - zuletzt);
      std::printf("vram-ballast: %ld MiB wurden frei und sind jetzt belegt\n", jetzt - zuletzt);
      std::fflush(stdout);
      zuletzt = frei_mib();
    } else if (jetzt < zuletzt) {
      zuletzt = jetzt;
    }
  }
  return 0;
}
