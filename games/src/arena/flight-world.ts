import Matter from "matter-js";
import type { Flight, Team } from "../core/model";

type BoardContact = (flight: Flight, startX: number, startY: number) => void;
type TokenBody = Matter.Body & { positionImpulse: Matter.Vector };
const worlds = new WeakMap<Team, FlightWorld>();

/** One independent vertical pinboard per team. The match clock is the only runner.
 * Saved positions and velocities use seconds, Matter normalizes velocity to 60 Hz. */
class FlightWorld {
  readonly engine = Matter.Engine.create({
    gravity: { x: 0, y: 1, scale: 620 / 1_000_000 },
    positionIterations: 6,
    velocityIterations: 1,
  });
  readonly bodies = new Map<Flight, TokenBody>();

  step(flights: Flight[], radius: number, dt: number, contact: BoardContact) {
    for (const [flight, body] of this.bodies) {
      if (!flights.includes(flight) || flight.queued) {
        Matter.Composite.remove(this.engine.world, body);
        this.bodies.delete(flight);
      }
    }
    for (const flight of flights) {
      if (flight.queued) continue;
      let body = this.bodies.get(flight);
      if (!body) {
        // A circumscribed rim keeps the 32-sided collision hull within 0.04 px of the coin face.
        body = Object.assign(
          Matter.Bodies.polygon(flight.x, flight.y, 32, radius / Math.cos(Math.PI / 32), {
            frictionAir: 0,
            friction: 0.16,
            restitution: 0.18,
            slop: 0,
            density: flight.heavy ? 0.0016 : 0.001,
          }),
          { positionImpulse: { x: 0, y: 0 } },
        );
        // Spin around the disc's face is tracked separately from its circular footprint.
        Matter.Body.setInertia(body, Infinity);
        Matter.Composite.add(this.engine.world, body);
        this.bodies.set(flight, body);
      }
      // Pin and guide contacts can reposition a token between Matter substeps.
      // Solve from that pose on both live and restored boards.
      body.positionImpulse.x = body.positionImpulse.y = 0;
      Matter.Body.setPosition(body, flight);

      Matter.Body.setVelocity(body, { x: (flight.vx * (1 - 0.13 * dt)) / 60, y: flight.vy / 60 });
    }
    if (this.engine.pairs.list.length) Matter.Pairs.clear(this.engine.pairs);
    Matter.Engine.update(this.engine, dt * 1000);
    for (const [flight, body] of this.bodies) {
      const startX = flight.x,
        startY = flight.y;
      flight.x = body.position.x;
      flight.y = body.position.y;
      flight.vx = body.velocity.x * 60;
      flight.vy = body.velocity.y * 60;
      flight.angle += flight.spin * dt;
      contact(flight, startX, startY);
    }
  }
}

export function advanceFlights(team: Team, radius: number, dt: number, contact: BoardContact) {
  let world = worlds.get(team);
  if (!world) {
    world = new FlightWorld();
    worlds.set(team, world);
  }
  world.step(team.flights, radius, dt, contact);
}
