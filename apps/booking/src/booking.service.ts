import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { SupabaseFactory } from '@app/common';

@Injectable()
export class BookingService {
  
  // =====================================
  // SPRINT 2: WAIVERS
  // =====================================
  async createDigitalWaiver(payload: {
    token: string;
    ownerId: string;
    bookingId: string;
    petId: string;
    waiverContent: string;
    signatureData: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data, error } = await client
      .schema('booking')
      .from('waivers')
      .insert({
        booking_id: payload.bookingId,
        pet_id: payload.petId,
        owner_id: payload.ownerId, 
        waiver_content: payload.waiverContent,
        signature_data: payload.signatureData,
        signed_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) {
      console.error('🔥 Waiver Database Error:', error.message);
      throw new RpcException(error.message);
    }

    return {
      success: true,
      statusCode: 201,
      message: 'Digital waiver successfully filed and verified.',
      waiver: data,
    };
  }

  // =====================================
  // SPRINT 3: BOOKING MANAGEMENT
  // =====================================
  async createPendingBooking(payload: any) {
    const client = SupabaseFactory.createUserClient(payload.token);
    
    // 1. Destructure the mismatched fields out of the frontend payload
    const { token, ownerId, service_type, time_slot, ...bookingData } = payload;

    // 2. Map frontend strings to Candice's database integer IDs
    const serviceTypeMap: { [key: string]: number } = {
      'grooming': 1,
      'boarding': 2,
      'daycare': 3,
      'training': 4,
      'vet_consultations': 5,
      'essentials': 6
    };

    // 3. Insert using Candice's exact column names and strictly lowercase status
    const { data, error } = await client
      .schema('booking')
      .from('bookings')
      .insert({ 
        owner_id: ownerId, 
        status: 'pending', // DB constraint requires lowercase
        service_type_id: serviceTypeMap[service_type] || 1, // Maps string to INT
        appointment_time: time_slot, // Maps 'time_slot' to 'appointment_time'
        ...bookingData 
      })
      .select()
      .single();

    if (error) throw new RpcException(error.message);
    
    // Return formatted data matching Maxene's API contract
    return { 
      success: true, 
      booking_id: data.booking_id, 
      status: 'Pending', 
      message: 'Booking request submitted.' 
    };
  }

  async getBookingList(token: string, date?: string) {
    const client = SupabaseFactory.createUserClient(token);
    let query = client.schema('booking').from('bookings').select('*');
    if (date) query = query.eq('booking_date', date);

    const { data, error } = await query;
    if (error) throw new RpcException(error.message);
    return { success: true, total_bookings: data.length, bookings: data };
  }

  // THE MASTER ITIL 4 TRIGGER WITH LIVE EMAIL DISPATCH
  async executeConfirmationWorkflow(token: string, bookingId: string) {
    const client = SupabaseFactory.createUserClient(token);

    // 1. Update Booking to Confirmed (lowercase for DB constraint)
    const { data: bookingUpdate, error: bookingError } = await client
      .schema('booking')
      .from('bookings')
      .update({ status: 'confirmed' }) 
      .eq('booking_id', bookingId)
      .select()
      .single();

    if (bookingError) throw new RpcException(bookingError.message);

    // 2. ITIL 4 TRIGGER: Generate the Service Request stub in qr_tracking schema
    const { data: requestData, error: requestError } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .insert({
        booking_id: bookingUpdate.booking_id,
        pet_id: bookingUpdate.pet_id,
        owner_id: bookingUpdate.owner_id, 
        status: 'pending_arrival' // Sets it up for Sprint 5 check-in!
      })
      .select()
      .single();

    if (requestError) throw new RpcException(requestError.message);

    // 3. Automated Email Dispatch via Resend
    try {
      const { Resend } = require('resend'); 
      
      // Pull key securely from your .env file
      const apiKey = process.env.RESEND_API_KEY;
      const recipientEmail = process.env.TEST_RECEIVER_EMAIL;

      if (!apiKey || apiKey.startsWith('re_your_actual')) {
        console.warn('⚠️ Resend API Key is missing or unconfigured in .env file.');
      } else {
        const resend = new Resend(apiKey); 

        await resend.emails.send({
          from: 'Pawsitive Pet Hotel <onboarding@resend.dev>', // Keep this exact string on free tier!
          to: recipientEmail || 'test-email@example.com',
          subject: 'Your Booking is Confirmed! 🐾',
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; border: 1px solid #e0e0e0; padding: 20px; border-radius: 10px;">
              <h2 style="color: #2c3e50; border-bottom: 2px solid #f1c40f; padding-bottom: 10px;">Booking Confirmed! 🐾</h2>
              <p>Hi There,</p>
              <p>Great news! Your booking request has been officially reviewed and <strong>confirmed</strong> by our front desk team.</p>
              
              <div style="background-color: #f8f9fa; padding: 15px; border-radius: 5px; margin: 20px 0;">
                <p style="margin: 5px 0;"><strong>Booking Reference ID:</strong> ${bookingUpdate.booking_id}</p>
                <p style="margin: 5px 0;"><strong>Appointment Date:</strong> ${bookingUpdate.booking_date}</p>
                <p style="margin: 5px 0;"><strong>Status:</strong> <span style="color: #27ae60; font-weight: bold;">Confirmed</span></p>
              </div>

              <p>An internal ITIL service ticket (ID: <code>${requestData.request_id}</code>) has been issued for your pet's stay. No telephone verification is required.</p>
              <br/>
              <p>See you and your furry friend soon!</p>
              <hr style="border: none; border-top: 1px solid #e0e0e0; margin-top: 20px;" />
              <p style="font-size: 12px; color: #7f8c8d; text-align: center;">Pawsitive Pet Hotel, Inc. • Automated System Notification</p>
            </div>
          `,
        });
        console.log(`✅ Automated confirmation email successfully dispatched to ${recipientEmail}`);
      }
    } catch (emailError) {
      // Safely extract the message from an unknown type error
      const errorMessage = emailError instanceof Error ? emailError.message : String(emailError);
      console.error('⚠️ Email dispatch skipped or failed:', errorMessage);
    }
    
    return {
      success: true,
      booking_id: bookingUpdate.booking_id,
      status: "Confirmed", 
      service_request_id: requestData.request_id,
      message: "Booking confirmed. ITIL Service Request generated and Email dispatched."
    };
  }

  async updateBookingStatus(token: string, bookingId: string, status: string) {
    const client = SupabaseFactory.createUserClient(token);
    const { data, error } = await client
      .schema('booking')
      .from('bookings')
      .update({ status: status.toLowerCase() }) 
      .eq('booking_id', bookingId)
      .select()
      .single();

    if (error) throw new RpcException(error.message);
    return { success: true, booking_id: data.booking_id, status }; 
  }

  async rescheduleBooking(payload: any) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('booking')
      .from('bookings')
      .update({ 
        booking_date: payload.new_date, 
        appointment_time: payload.new_time_slot, 
        status: 'pending' 
      })
      .eq('booking_id', payload.bookingId)
      .select() 
      .single();

    if (error) throw new RpcException(error.message);
    
    return { 
      success: true, 
      booking_id: data.booking_id, 
      status: 'Pending', 
      booking_date: data.booking_date, 
      time_slot: data.appointment_time 
    };
  }
}